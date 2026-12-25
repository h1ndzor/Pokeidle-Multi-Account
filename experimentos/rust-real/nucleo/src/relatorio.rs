//! Texto do relatório do teste. Só entram números, nomes de site, versões e textos fixos deste app.
use crate::medicao::{avaliar, maior_silencio, media, Janela, Memoria, Veredito, SEG_JANELA};
use std::fmt::Write;

#[derive(Debug, Clone, Default)]
pub struct Conta {
    pub aberta: Vec<Janela>,
    pub escondida: Vec<Janela>,
    pub conexoes_fechadas: u64,
    pub quedas_da_pagina: u64,
    pub extensoes: Vec<String>,
    /// Nome do site e quantas vezes foi bloqueado.
    pub bloqueados: Vec<(String, u64)>,
}

#[derive(Debug, Clone, Default)]
pub struct Teste {
    pub quando: String,
    pub motor: String,
    pub minutos_pedidos: u64,
    /// Motivo que tira o valor do teste (PC suspenso, janela reaberta antes da hora…).
    pub invalido: Option<String>,
    pub contas: Vec<Conta>,
    pub memoria_aberta: Memoria,
    pub memoria_escondida: Vec<Memoria>,
}

/// Frase por conta, usada no relatório e no aviso do fim do teste.
pub fn frase(c: &Conta, invalido: bool) -> &'static str {
    match avaliar(&c.aberta, &c.escondida) {
        Veredito::SemBase => "NÃO DEU PARA AVALIAR: quase sem mensagens do jogo com a janela aberta (faça o login e deixe a conta jogando)",
        _ if invalido => "NÃO VALE COMO PROVA: veja o motivo no começo do relatório",
        Veredito::Ensaio => "manteve o ritmo, mas o tempo foi curto (ensaio; a prova precisa de 10 minutos ou mais)",
        Veredito::Continuou => "CONTINUOU funcionando com a janela escondida",
        Veredito::Caiu => "O RITMO CAIU ou parou com a janela escondida",
    }
}

pub fn texto(t: &Teste) -> String {
    let mut s = String::new();
    let _ = writeln!(s, "TESTE DO APP EM RUST - {}", t.quando);
    let _ = writeln!(s, "Navegador embutido (WebView2): {}", t.motor);
    let _ = writeln!(s, "Tempo pedido com a janela escondida: {} min", t.minutos_pedidos);
    if let Some(m) = &t.invalido {
        let _ = writeln!(s, "ATENÇÃO, ESTE TESTE NÃO VALE COMO PROVA: {m}");
    }
    for (i, c) in t.contas.iter().enumerate() {
        let _ = writeln!(s, "\nCONTA {}: {}", i + 1, frase(c, t.invalido.is_some()));
        for (nome, j) in [("aberta", &c.aberta), ("escondida", &c.escondida)] {
            let _ = writeln!(s, "  Janela {nome}: {:.1} mensagens recebidas e {:.1} enviadas a cada {SEG_JANELA} s; maior silêncio: {} s; medido por {} s",
                media(j, |x| x.recebidas), media(j, |x| x.enviadas), maior_silencio(j) as u64 * SEG_JANELA, j.len() as u64 * SEG_JANELA);
        }
        let _ = writeln!(s, "  Conexões fechadas desde que o app abriu: {}; processos do navegador que caíram: {}", c.conexoes_fechadas, c.quedas_da_pagina);
        let _ = writeln!(s, "  Extensões: {}", if c.extensoes.is_empty() { "nenhuma".into() } else { c.extensoes.join(", ") });
        let sites: Vec<String> = c.bloqueados.iter().map(|(n, q)| format!("{n} ({q}x)")).collect();
        let _ = writeln!(s, "  Sites bloqueados: {}", if sites.is_empty() { "nenhum".into() } else { sites.join(", ") });
    }
    let _ = writeln!(s, "\nMEMÓRIA (app + navegador embutido + 4 contas)");
    let _ = writeln!(s, "  Janela aberta: {}", t.memoria_aberta.texto());
    for (i, m) in t.memoria_escondida.iter().enumerate() {
        let _ = writeln!(s, "  Escondida, medida {}: {}", i + 1, m.texto());
    }
    s.push_str("\nEste arquivo não tem senhas, cookies, conteúdo de mensagens nem endereços completos.\n");
    s
}

#[cfg(test)]
mod testes {
    use super::*;

    fn teste() -> Teste {
        let j = Janela { recebidas: 10, enviadas: 1 };
        Teste {
            quando: "25/12/2026 10:00".into(),
            motor: "143.0".into(),
            minutos_pedidos: 10,
            contas: vec![Conta { aberta: vec![j; 6], escondida: vec![j; 60], bloqueados: vec![("exemplo.com".into(), 2)], ..Default::default() }, Conta::default()],
            memoria_escondida: vec![Memoria::default()],
            ..Default::default()
        }
    }

    #[test]
    fn relatorio_completo() {
        let s = texto(&teste());
        assert!(s.contains("CONTA 1: CONTINUOU") && s.contains("CONTA 2: NÃO DEU PARA AVALIAR"), "{s}");
        assert!(s.contains("exemplo.com (2x)") && s.contains("medido por 600 s") && s.contains("não consegui medir"), "{s}");
    }

    #[test]
    fn teste_invalido_nunca_diz_que_continuou() {
        let t = Teste { invalido: Some("o computador dormiu".into()), ..teste() };
        let s = texto(&t);
        assert!(!s.contains("CONTINUOU") && s.contains("o computador dormiu"), "{s}");
    }
}
