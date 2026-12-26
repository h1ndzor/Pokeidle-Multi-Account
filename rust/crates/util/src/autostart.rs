//! Porta das funções puras de `src/autostart.js` (o objeto `app` do Electron fica em `rust/app`).
//! O início com o Windows só existe no app instalado; o programa é aberto com este argumento quando o Windows o inicia.

/// `flag` de `src/autostart.js`.
pub const FLAG: &str = "--iniciado-pelo-windows";

/// `supported`: Windows e app empacotado (fora de desenvolvimento).
pub fn suportado(plataforma: &str, empacotado: bool) -> bool {
    plataforma == "win32" && empacotado
}

/// `startedByWindows(argv)`.
pub fn iniciado_pelo_windows<'a>(args: impl IntoIterator<Item = &'a str>) -> bool {
    args.into_iter().any(|a| a == FLAG)
}

/// `createWindow(autostart.supported && config.trayMode && autostart.startedByWindows(process.argv))`.
pub fn inicio_escondido(suportado: bool, tray_mode: bool, iniciado_pelo_windows: bool) -> bool {
    suportado && tray_mode && iniciado_pelo_windows
}

/// Linha que vai para o registro do Windows (nome do valor: `PokeIdleMultiRust`).
pub fn comando_de_inicio(executavel: &str) -> String {
    format!("\"{executavel}\" {FLAG}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn igual_ao_autostart_js() {
        assert_eq!(FLAG, "--iniciado-pelo-windows");
        assert!(suportado("win32", true));
        assert!(!suportado("win32", false));
        assert!(!suportado("linux", true));
        assert!(iniciado_pelo_windows(["app.exe", FLAG]));
        assert!(!iniciado_pelo_windows(["app.exe", "--outra-coisa"]));
        assert!(!iniciado_pelo_windows([FLAG, "--x"].into_iter().take(0)));
        assert!(inicio_escondido(true, true, true));
        assert!(!inicio_escondido(false, true, true));
        assert!(!inicio_escondido(true, false, true));
        assert!(!inicio_escondido(true, true, false));
        assert_eq!(comando_de_inicio(r"C:\Jogos\Poke Idle\pokeidle-multi-rust.exe"), r#""C:\Jogos\Poke Idle\pokeidle-multi-rust.exe" --iniciado-pelo-windows"#);
    }
}
