<?php
// Run with: php tests/startup.php
// In-memory actions: no credentials, mail server or user data.
namespace MailSo\Base { class Http {} }
namespace MailSo\Log { class Logger { public array $errors = []; public function WriteExceptionShort($e): void { $this->errors[] = $e; } } }
namespace SnappyMail { class Log { public static function warning(string $prefix, string $message): void {} } }
namespace RainLoop\Exceptions {
    class ClientException extends \Exception {
        public function __construct(int $code, ?\Throwable $previous = null, string $message = '') { parent::__construct($message, $code, $previous); }
    }
}
namespace RainLoop\Plugins {
    class Manager {
        public array $hooks = [];
        public function RunHook(string $name, array $args = []): self {
            $this->hooks[] = $name;
            if ('json.after-MessageList' === $name) $args[0]['Result']['enriched'] = true;
            return $this;
        }
    }
}
namespace RainLoop {
    class Notifications { public const InvalidInputArgument = 903; }
    class Utils { public static function jsonEncode($value): string { return \json_encode($value, \JSON_UNESCAPED_UNICODE | \JSON_UNESCAPED_SLASHES); } }
    class Actions {
        public array $params = [], $contexts = [];
        public Plugins\Manager $plugins;
        public \MailSo\Log\Logger $logger;
        public ?object $main = null;
        public array $linked = [];
        public string $context = '';
        public bool $failing = false;
        public string $pluginsLink = 'Plugins/0/User/abc/';
        public function __construct() { $this->plugins = new Plugins\Manager; $this->logger = new \MailSo\Log\Logger; }
        public function Plugins(): Plugins\Manager { return $this->plugins; }
        public function Logger(): \MailSo\Log\Logger { return $this->logger; }
        public function SetActionParams(array $params, string $method): void { $this->params = $params; }
        public function DoFolders(): array { return ['Result' => ['folders' => \array_keys($this->params)]]; }
        public function DoMessageList(): array {
            if ('missing' === $this->params['folder']) throw new Exceptions\ClientException(104);
            return ['Result' => ['folder' => $this->params['folder']]];
        }
        public function DoLogout(): array { throw new \LogicException('A batch must never reach this'); }
        public function ExceptionResponse(\Throwable $e): array { return ['Result' => false, 'code' => $e->getCode()]; }
        public function SetAccountContext(string $context): void { $this->context = $this->contexts[] = $context; }
        public function getMainAccountFromToken(bool $throw = true): ?object { return $this->main; }
        public function getAccountFromToken(bool $throw = true): ?object {
            return 'main' === $this->context ? $this->main : ($this->linked[$this->context] ?? null);
        }
        public function AppData(bool $admin): array {
            if ($this->failing) throw new \RuntimeException('AppData');
            return ['Auth' => true, 'StaticLibsJs' => '/js/min/libs.min.js?v=1', 'PluginsLink' => $this->pluginsLink,
                'System' => ['assetVersion' => '2'], 'accountHash' => $this->getAccountFromToken()->Hash(), 'title' => "</script><script>alert('&')</script>"];
        }
        public function DoAccountsAndIdentities(): array { return ['Result' => ['Accounts' => []]]; }
    }
}
namespace {
    \define('APP_SALT', 'fixture-salt');
    require __DIR__ . '/../app/snappymail/v/2.38.2/app/libraries/RainLoop/ServiceActions.php';

    final class StartupAccount {
        public function __construct(private string $hash, private string $secret = 'secret') {}
        public function Hash(): string { return $this->hash; }
        public function CryptKey(): string { return $this->secret; }
    }
    $count = 0;
    $check = function (bool $ok, string $label) use (&$count): void {
        if (!$ok) throw new \RuntimeException($label);
        ++$count;
    };
    $actions = new \RainLoop\Actions;
    $service = new \RainLoop\ServiceActions(new \MailSo\Base\Http, $actions);
    $batch = fn($requests) => (new \ReflectionMethod($service, 'runBatch'))->invoke($service, $requests);

    // Batch
    $answers = $batch([['Action' => 'Folders'], ['Action' => 'MessageList', 'folder' => 'INBOX']]);
    $check(['Folders', 'MessageList'] === \array_column($answers, 'Action') && 'INBOX' === $answers[1]['Result']['folder'],
        'Answers keep the order of their requests');
    $check(['Action'] === $answers[0]['Result']['folders'], 'Every request gets its own parameters');
    $check(true === $answers[1]['Result']['enriched'] && [
        'json.before-Folders', 'json.after-Folders', 'json.before-MessageList', 'json.after-MessageList'
    ] === $actions->plugins->hooks, 'Plugins see batched actions like single ones');
    $answers = $batch([['Action' => 'MessageList', 'folder' => 'missing'], ['Action' => 'Folders']]);
    $check(false === $answers[0]['Result'] && 104 === $answers[0]['code'] && $answers[1]['Result'],
        'One refused request does not hide the others');
    foreach (['Logout', 'Batch', 'folders', '', null, ['Folders']] as $action) {
        $answers = $batch([['Action' => $action]]);
        $check(false === $answers[0]['Result'] && 903 === $answers[0]['code'], 'Only the two read actions are accepted');
    }
    $check(false === $batch(['Folders'])[0]['Result'], 'A malformed request is refused');
    foreach ([null, 'Folders', [], \array_fill(0, 3, ['Action' => 'Folders'])] as $requests) {
        try {
            $batch($requests);
            $check(false, 'A batch has one or two requests');
        } catch (\RainLoop\Exceptions\ClientException $e) {
            $check(903 === $e->getCode(), 'A batch has one or two requests');
        }
    }

    // Page data
    $page = fn(string $context) => $service->startupData($context, '/apps/nextsnapmail/');
    $json = fn(string $context) => \json_decode($page($context)['Data'], true);
    $main = \str_repeat('a', 40);
    $work = \str_repeat('b', 40);
    $check(null === $page(''), 'A logged-out page carries nothing');
    $actions->main = new StartupAccount($main);
    $actions->linked = [$work => new StartupAccount($work)];
    $data = $json('');
    $check(!\preg_match('/[<>&]/', $page('')['Data']) && "</script><script>alert('&')</script>" === $data['appData']['title'],
        'The JSON cannot leave its script element and keeps its values');
    $check($main === $data['appData']['accountHash'] && 32 === \strlen(\base64_decode($data['cacheKey'], true)),
        'The page describes the main account and carries a 256-bit key');
    $linked = $json($work);
    $check($work === $linked['appData']['accountHash'] && $linked['cacheKey'] !== $data['cacheKey'],
        'The address selects the linked account, which has its own key');
    $check($data['cacheKey'] === $json('')['cacheKey'], 'The key is stable between visits');
    $actions->main = new StartupAccount($main, 'other');
    $check($data['cacheKey'] !== $json('')['cacheKey'], 'Another secret gives another key');
    foreach ([\str_repeat('c', 40), '../' . $work, $work . "\n"] as $context) {
        $check($main === $json($context)['appData']['accountHash'],
            'An unknown or malformed account opens the main one');
    }
    $check(['/js/min/libs.min.js?v=1&v=2', '/js/min/app.min.js?v=1&v=2', '/apps/nextsnapmail/?/Plugins/0/User/abc/'] === $page('')['Scripts'],
        'Libraries, application and plugins are listed in their order');
    $actions->pluginsLink = '';
    $check(2 === \count($page('')['Scripts']), 'Plugins are optional');
    $actions->failing = true;
    $check(null === $page('') && 1 === \count($actions->logger->errors),
        'A failure is logged and leaves the page usable');
    echo "$count startup checks passed\n";
}
