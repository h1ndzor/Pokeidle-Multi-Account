//! Todos os pedidos que as telas podem fazer e se já existem no Rust. Um pedido que não existe é recusado com
//! [`NAO_DISPONIVEL`]: nada é gravado nem fingido. A ordem das etapas está em `rust/montagem-plano.md`.

pub const NAO_DISPONIVEL: &str = "Ainda não disponível nesta versão em Rust.";
/// O jogo proíbe estas funções (Termos do jogo, seção 5): a tela não as mostra, e um pedido antigo não as religa.
pub const PROIBIDO: &str = "Não disponível: a regra do jogo não permite esta função.";

/// Já atendidos. Nenhum clica, gasta, troca de caça ou mexe na Torre.
pub const FUNCIONAM: [&str; 93] = [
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
    // Etapa 4: backup das configurações (exportar, conferir, aplicar e reiniciar), com a mesma regra do app atual.
    "backup-export", "backup-preview", "backup-apply", "backup-restart",
    // Etapa 6: as janelas escondidas e mudas das lives oficiais. O saldo vem desligado e só lê. Ligar o baú ou
    // o Daily da Kick é recusado com o texto acima: nada clica na página.
    "lives-app-config", "lives-app-login", "lives-app-logout", "lives-app-open", "lives-app-close", "lives-app-reload",
    // Preferência pelas seguidas e troca automática: favorito manual e modo (trocar sozinha ou só avisar).
    "lives-app-favorite", "lives-app-swap",
    // Lembretes das diárias (só texto, no horário escolhido): o app não faz nada no jogo.
    "daily-reminder",
    // Só deste app, pelo cartão que `rust/app/ponte.js` põe em Desempenho: o relatório de memória por grupo, sem dado pessoal.
    "memory-report", "memory-report-copy",
    // A /hunt for PokeIdle, só para consulta (Termos de 28/12/2026): importar do navegador (só da pasta do ID da loja), ligar
    // ou desligar por conta e remover. O app só a carrega na página da conta; não lê o que ela mostra nem age por ela.
    "hunt-import", "hunt-enabled", "hunt-remove",
];

/// (etapa do plano, pedidos)
pub const FALTAM: [(u8, &[&str]); 4] = [
    (4, &["memory-options",
        "browsers", "estrito-sites", "open-live",
        "close-popups"]),
    (6, &["twitch-config",
        "twitch-login", "twitch-logout", "twitch-watch", "kick-options", "kick-install", "kick-violentmonkey", "kick-copy"]),
    (8, &["mobile-status", "mobile-serve-check"]),
    (9, &["update", "update-channel"]),
];

/// Funções que a regra do jogo proíbe: o Rotom Sniper (compra sozinho), a atualização sozinha da /hunt, a /hunt de uma pasta
/// escolhida à mão (dela não se sabe a origem), automações e ações remotas pelo celular. Nenhuma existe no app, e um pedido antigo é recusado sem gravar nem agir. A lista fica aqui para o
/// teste e para o plano não as prometerem de novo.
pub const PROIBIDOS: [&str; 26] = [
    "sniper-import", "sniper-folder", "sniper-enabled", "sniper-remove", "sniper-auto-update", "sniper-cockpit", "sniper-copy",
    "hunt-auto-update", "hunt-folder",
    "ultra", "passe", "daily", "passe-auto", "auto-hunt", "auto-hunt-v2-config", "torre-swap", "torre-escolha", "torre-auto",
    "mobile-start", "mobile-stop", "mobile-set-origin", "mobile-actions-opt-in", "mobile-pair-open",
    "mobile-pair-approve", "mobile-revoke", "mobile-revoke-all",
];

pub fn funciona(pedido: &str) -> bool {
    FUNCIONAM.contains(&pedido)
}

pub fn falta(pedido: &str) -> bool {
    FALTAM.iter().any(|(_, l)| l.contains(&pedido))
}

pub fn proibido(pedido: &str) -> bool {
    PROIBIDOS.contains(&pedido)
}
