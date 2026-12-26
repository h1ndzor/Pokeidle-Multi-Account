//! Decisão do menu da bandeja, sem o Windows: o app registra UM ouvinte global e consulta esta função a cada evento.
//! Recriar o ícone (ligar, desligar e ligar de novo) não pode registrar outro ouvinte nem acumular ações.

/// As duas únicas ações do menu mínimo da bandeja.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AcaoDaBandeja {
    Abrir,
    Sair,
}

/// Traduz o id do item do menu. Qualquer outro id é ignorado (não dispara ação nenhuma).
pub fn acao_do_menu(id: &str) -> Option<AcaoDaBandeja> {
    match id {
        "abrir" => Some(AcaoDaBandeja::Abrir),
        "sair" => Some(AcaoDaBandeja::Sair),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn so_os_dois_itens_do_menu_tem_acao() {
        assert_eq!(acao_do_menu("abrir"), Some(AcaoDaBandeja::Abrir));
        assert_eq!(acao_do_menu("sair"), Some(AcaoDaBandeja::Sair));
        for id in ["", "Abrir", "fechar", "abrir ", "sair2"] {
            assert_eq!(acao_do_menu(id), None, "{id}");
        }
    }
}
