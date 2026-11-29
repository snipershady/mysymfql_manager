import { Controller } from '@hotwired/stimulus';
import { Modal } from 'bootstrap';
import { escapeHtml, showToast } from './ui.js';
import { compact, number, refreshLoop, severityBadge, sqlPlaceholders } from './cockpit.js';

/** sessionStorage key read once by the query console: a statement to put in its editor (never run). */
export const QUERY_DRAFT_KEY = 'mysymfql.query-draft';

/*
 * Base of the cockpit controllers: loads `dataUrl` (JSON), refreshes it every N seconds while the tab is visible,
 * shows the overall state and the time of the last refresh, and passes the data to render(). Subclasses implement
 * render(json). Not registered as a controller itself (it lives in lib/).
 *
 * Also the detail dialog of the heaviest statements (partial schema/_cockpit_statement_modal.html.twig): render()
 * keeps the rows in `this.statements` and builds the cells with statementCell(); a click opens the full texts.
 * The rows are copied into the dialog when it opens, so a refresh in the background does not change it.
 */
export default class extends Controller {
    static targets = [
        'severity', 'updated', 'auto', 'interval', 'error',
        'statementModal', 'statementSchema', 'statementMeta', 'statementSample', 'statementSampleNote',
        'statementDigest', 'statementDigestNote', 'statementCopySample', 'statementConsole',
    ];
    static values = { dataUrl: String, name: String, queryUrl: String };

    connect() {
        this.loading = false;
        /** rows of the heaviest-statements table last rendered, by position */
        this.statements = [];
        /** statement shown in the dialog */
        this.statement = null;
        this.start();
    }

    disconnect() {
        this.stop?.();
        this.abort?.abort();
    }

    start() {
        this.stop?.();
        this.stop = null;
        if (this.autoTarget.checked) {
            this.stop = refreshLoop(() => this.load(), Number(this.intervalTarget.value));
        } else {
            this.load();
        }
    }

    toggle() {
        this.start();
    }

    refresh() {
        this.load();
    }

    async load() {
        if (this.loading) {
            return;
        }
        this.loading = true;
        this.abort = new AbortController();
        try {
            const response = await fetch(this.dataUrlValue, { signal: this.abort.signal });
            const json = await response.json();
            if (!response.ok || !json.is_valid) {
                throw new Error(json.message ?? `HTTP ${response.status}`);
            }
            this.errorTarget.classList.add('d-none');
            this.severityTarget.innerHTML = severityBadge(json.severity);
            this.updatedTarget.textContent = `Aggiornato alle ${new Date(json.generated_at).toLocaleTimeString('it-IT')}`;
            this.render(json);
        } catch (error) {
            if (error.name !== 'AbortError') {
                this.errorTarget.innerHTML = `<i class="fa-solid fa-circle-xmark me-1"></i>Impossibile leggere i dati: ${escapeHtml(error.message)}`;
                this.errorTarget.classList.remove('d-none');
            }
        } finally {
            this.loading = false;
        }
    }

    render() {}

    showStatement(event) {
        const row = this.statements[Number(event.currentTarget.dataset.index)];
        if (!row) {
            return;
        }
        const sample = row.sample_text ?? null;
        const placeholders = sample === null ? 0 : sqlPlaceholders(sample);
        this.statement = { row, sample };

        this.statementSchemaTarget.textContent = row.schema_name ?? '(nessuno schema)';
        this.statementMetaTarget.innerHTML = [
            `<strong>${escapeHtml(compact(row.executions))}</strong> esecuzioni`,
            `tempo totale <strong>${escapeHtml(number(row.total_seconds, 1))} s</strong>`,
            `medio <strong>${escapeHtml(number(row.avg_seconds * 1000, 2))} ms</strong>`,
            `righe esaminate ${escapeHtml(compact(row.rows_examined))}, inviate ${escapeHtml(compact(row.rows_sent))}`,
            row.first_seen ? `vista dal ${escapeHtml(row.first_seen)} al ${escapeHtml(row.last_seen ?? '')}` : '',
        ].filter(Boolean).join(' · ');

        const notes = [];
        if (sample === null) {
            notes.push(['secondary', 'MySQL non ha registrato un esempio per questo statement (QUERY_SAMPLE_TEXT vuoto): resta solo il testo normalizzato.']);
        } else {
            notes.push(['muted', `Esecuzione più lenta fra quelle campionate${row.sample_seen ? ` (${row.sample_seen}` : ''}${row.sample_seconds !== null && row.sample_seconds !== undefined ? `, ${number(row.sample_seconds * 1000, 2)} ms)` : row.sample_seen ? ')' : ''}. Le password dopo IDENTIFIED BY / PASSWORD sono oscurate.`]);
            if (placeholders > 0) {
                notes.push(['warning', `Contiene ${placeholders} segnaposto ?: è un prepared statement lato server e MySQL non registra i valori passati. Sostituirli a mano prima di eseguirlo.`]);
            }
            if (row.sample_truncated) {
                notes.push(['warning', 'Testo troncato da MySQL (performance_schema_max_sql_text_length): non è completo e così non può essere eseguito.']);
            }
        }
        this.statementSampleNoteTarget.innerHTML = notes.map(([color, text]) => `<div class="text-${color}">${color === 'warning' ? '<i class="fa-solid fa-triangle-exclamation me-1"></i>' : ''}${escapeHtml(text)}</div>`).join('');
        this.statementSampleTarget.textContent = sample ?? '–';
        this.statementCopySampleTarget.disabled = sample === null;

        this.statementDigestNoteTarget.innerHTML = row.digest_truncated
            ? '<div class="text-warning"><i class="fa-solid fa-triangle-exclamation me-1"></i>Testo troncato da MySQL (performance_schema_max_digest_length).</div>'
            : '<div class="text-muted">I valori letterali sono sostituiti da ?: stesso digest = stessa forma della query.</div>';
        this.statementDigestTarget.textContent = row.digest_text ?? '';

        const link = this.statementConsoleTarget;
        const canOpen = Boolean(row.schema_name && this.queryUrlValue && this.nameValue);
        link.classList.toggle('d-none', !canOpen);
        if (canOpen) {
            link.href = `${this.queryUrlValue}?name=${encodeURIComponent(this.nameValue)}&db_name=${encodeURIComponent(row.schema_name)}`;
        }

        Modal.getOrCreateInstance(this.statementModalTarget).show();
    }

    async copyStatement(event) {
        const button = event.currentTarget;
        const text = button.dataset.copy === 'sample' ? this.statement?.sample : this.statement?.row.digest_text;
        if (!text) {
            return;
        }
        try {
            await navigator.clipboard.writeText(text);
            const original = button.innerHTML;
            button.innerHTML = '<i class="fa-solid fa-check me-1"></i>Copiato';
            setTimeout(() => { button.innerHTML = original; }, 2000);
        } catch {
            showToast('Impossibile copiare negli appunti.', false);
        }
    }

    /** Hands the statement to the query console (sample if any, else the digest); the link then navigates there. */
    openInConsole() {
        const { row, sample } = this.statement ?? {};
        if (!row) {
            return;
        }
        sessionStorage.setItem(QUERY_DRAFT_KEY, JSON.stringify({ name: this.nameValue, db: row.schema_name, sql: sample ?? row.digest_text }));
    }
}
