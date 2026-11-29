/*
 * Content-Security-Policy + Turbo Drive.
 *
 * The document keeps the policy (and so the nonce) of its first full page load, but every Turbo visit
 * replaces <meta name="csp-nonce"> with the one of the new response, whose nonce that policy does not
 * allow. Libraries reading the meta for the <style> they inject (Altcha, Turbo, CodeMirror) would then be
 * blocked: restore the original value after every Turbo render. Imported first by assets/app.js.
 *
 * turbo:render comes after the new body is in place, so Stimulus controllers may already have connected and read
 * the new value: code that needs the nonce calls cspNonce() instead of reading the meta.
 *
 * Only nonces already issued by the server are reused, on markup that comes from the server's own response (same
 * origin, fetched by Turbo): this does not let any other script in.
 */
const meta = () => document.querySelector('meta[name="csp-nonce"]');
const originalNonce = meta()?.content;
// Script nonce of the policy in force: the import map is tracked (data-turbo-track), so Turbo keeps the original
// element. Read through the property: browsers hide the nonce attribute once the element is in the document.
const originalScriptNonce = document.querySelector('script[type="importmap"]')?.nonce || originalNonce;

if (originalNonce) {
    document.addEventListener('turbo:render', () => {
        const current = meta();
        if (current) {
            current.content = originalNonce;
        }
    });

    // Inline <script>/<style> of the new page (in dev: the web debug toolbar, whose nonces the profiler adds to
    // each response's policy) carry nonces the document's policy does not know: Turbo would re-create the scripts
    // with them and the browser would block them (toolbar stuck on "loading"). Give them the nonces in force.
    document.addEventListener('turbo:before-render', (event) => {
        event.detail.newBody.querySelectorAll('script[nonce]').forEach((el) => el.setAttribute('nonce', originalScriptNonce));
        event.detail.newBody.querySelectorAll('style[nonce]').forEach((el) => el.setAttribute('nonce', originalNonce));
    });
}

/** Nonce of the document's policy (first full page load). */
export function cspNonce() {
    return originalNonce ?? meta()?.content ?? '';
}
