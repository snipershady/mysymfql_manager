<?php

declare(strict_types=1);

namespace App\Tests\Functional;

use App\Tests\Fixtures\TestCatalog;
use PHPUnit\Framework\Attributes\DataProvider;
use Symfony\Component\HttpFoundation\Response;

/**
 * The access_control rules of config/packages/security.yaml that are not a single plain role of an area:
 * /logout for any logged-in user (ROLE_DISABLED included: it does not inherit ROLE_USER) and /schema for ROLE_USER,
 * which admins inherit through the role hierarchy (since Symfony 8.2 a rule with several roles is deprecated).
 */
final class AccessControlTest extends FunctionalTestCase
{
    /**
     * @return iterable<string, array{string}>
     */
    public static function loggedInUsers(): iterable
    {
        yield 'admin' => [TestCatalog::ADMIN];
        yield 'user' => [TestCatalog::OWNER];
        yield 'disabled' => [TestCatalog::DISABLED];
    }

    #[DataProvider('loggedInUsers')]
    public function testAnyLoggedInUserCanLogOut(string $username): void
    {
        $this->loginAs($username);

        $this->client->request('GET', '/logout');
        $this->assertResponseRedirects();
        $this->assertNotSame(Response::HTTP_FORBIDDEN, $this->client->getResponse()->getStatusCode());

        // The session is gone: a protected page sends to the login form again.
        $this->client->request('GET', '/');
        $this->assertResponseRedirects('/login');
    }

    public function testSchemaAreaIsOpenToUsersAndAdmins(): void
    {
        $this->loginAs(TestCatalog::OWNER);
        $this->client->request('GET', '/schema/databases');
        $this->assertResponseIsSuccessful();

        $this->loginAs(TestCatalog::ADMIN);
        $this->client->request('GET', '/schema/databases');
        $this->assertResponseIsSuccessful();
    }

    public function testSchemaAreaIsClosedToDisabledAndAnonymousUsers(): void
    {
        $this->client->request('GET', '/schema/databases');
        $this->assertResponseRedirects('/login');

        $this->loginAs(TestCatalog::DISABLED);
        $this->client->request('GET', '/schema/databases');
        $this->assertResponseStatusCodeSame(Response::HTTP_FORBIDDEN);
    }
}
