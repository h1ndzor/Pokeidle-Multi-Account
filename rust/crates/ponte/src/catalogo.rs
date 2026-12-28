//! Todos os pedidos que as telas podem fazer e se já existem no Rust. Um pedido que não existe é recusado com
//! [`NAO_DISPONIVEL`]: nada é gravado nem fingido. A ordem das etapas está em `rust/montagem-plano.md`.

pub const NAO_DISPONIVEL: &str = "Ainda não disponível nesta versão em Rust.";

/// Já atendidos. Nenhum clica, gasta, troca de caça ou mexe na Torre.
pub const FUNCIONAM: [&str; 97] = [
    "state", "open-section", "close-panels", "address", "account-menu", "command-overlay", "rail-indicators", "toggle-header", "back-grid",
    "grid", "view-mode", "focus", "focus-switch", "report-focus", "rail-collapse", "focus-collapse", "light-mode", "light-pin", "light-focus",
    "set-palette", "set-density", "set-text", "set-motion", "identity", "order", "account-count", "enabled", "url", "refresh", "refresh-active",
    "mute", "zoom", "objective-add", "objective-toggle", "objective-remove", "setup-open", "setup-finish", "shortcut-capture", "shortcuts-save",
    "log-read", "log-clear", "log-open-folder", "history-read", "rare-reset", "recovery-refresh",
    "report-toggle", "report-mini", "report-open", "history-export", "recovery-browser",
    "health-options", "notify-options", "notify-test", "quiet-options", "alert-rules", "account-alerts",
    "remote-options", "remote-test", "remote-discover", "period-options", "period-test",
    "keep-awake", "tray-mode", "start-with-windows", "economy", "hidden-economy",
    // Etapa 4: opções do Windows, perfis de desempenho, agenda, novidades da versão e relatório de problema.
    "profile-apply", "profile-undo", "schedule-save", "release-notes-dismiss", "problem-report-copy",
    "password-save", "password-remove", "password-now", "password-unlock",
    // Etapa 5: as extensões que a pessoa importa e liga nas contas do jogo. O app só as carrega: o que elas fazem é delas.
    // (Desde a revisão de 27/12: nas contas comuns elas ficam DESLIGADAS; o modo experimental não volta sem ordem nova.)
    "sniper-import", "sniper-folder", "sniper-enabled", "sniper-remove", "hunt-import", "hunt-folder", "hunt-enabled", "hunt-remove",
    // Etapa 4: backup das configurações (exportar, conferir, aplicar e reiniciar), com a mesma regra do app atual.
    "backup-export", "backup-preview", "backup-apply", "backup-restart",
    // Etapa 6: as janelas escondidas e mudas das lives oficiais. O saldo vem desligado e só lê. Ligar o baú ou
    // o Daily da Kick é recusado com o texto acima: nada clica na página.
    "lives-app-config", "lives-app-login", "lives-app-logout", "lives-app-open", "lives-app-close", "lives-app-reload",
    // Preferência pelas seguidas e troca automática: favorito manual e modo (trocar sozinha ou só avisar).
    "lives-app-favorite", "lives-app-swap",
    // Só deste app, pelo cartão que `rust/app/ponte.js` põe em Desempenho: o relatório de memória por grupo, sem dado pessoal.
    "memory-report", "memory-report-copy",
];

/// (etapa do plano, pedidos)
pub const FALTAM: [(u8, &[&str]); 6] = [
    (4, &["memory-options",
        "browsers", "estrito-sites", "open-live",
        "close-popups"]),
    (5, &["sniper-auto-update", "sniper-cockpit", "sniper-copy", "hunt-auto-update"]),
    (6, &["twitch-config",
        "twitch-login", "twitch-logout", "twitch-watch", "kick-options", "kick-install", "kick-violentmonkey", "kick-copy"]),
    (7, &["ultra", "passe", "daily", "passe-auto", "auto-hunt", "auto-hunt-v2-config", "torre-swap", "torre-escolha", "torre-auto"]),
    (8, &["mobile-status", "mobile-serve-check", "mobile-start", "mobile-stop", "mobile-set-origin", "mobile-actions-opt-in", "mobile-pair-open",
        "mobile-pair-approve", "mobile-revoke", "mobile-revoke-all"]),
    (9, &["update", "update-channel"]),
];

pub fn funciona(pedido: &str) -> bool {
    FUNCIONAM.contains(&pedido)
}

pub fn falta(pedido: &str) -> bool {
    FALTAM.iter().any(|(_, l)| l.contains(&pedido))
}
