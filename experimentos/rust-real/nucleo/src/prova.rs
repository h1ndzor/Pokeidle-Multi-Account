//! Julgamento das provas da CI. Só há aprovação com evidência positiva: silêncio, falha de comunicação ou leitura
//! que não veio viram "não confirmado", e o .exe não é publicado.
use serde_json::Value;

#[derive(Debug, Clone, PartialEq)]
pub enum Prova {
    Confirmado,
    NaoConfirmado(String),
    /// O app deixou passar.
    Falhou(String),
}

impl Prova {
    pub fn resultado(self, detalhe: String) -> Result<String, String> {
        match self {
            Prova::Confirmado => Ok(detalhe),
            Prova::NaoConfirmado(m) => Err(format!("NÃO CONFIRMADO: {m} [{detalhe}]")),
            Prova::Falhou(m) => Err(format!("FALHOU: {m} [{detalhe}]")),
        }
    }
}

/// (site usado só por esta tentativa, saiu do service worker?)
pub const TENTATIVAS: [(&str, bool); 5] = [
    ("open-pagina.invalid", false), // window.open: também prova que o bloqueio É observado quando acontece.
    ("janela-pagina.invalid", false),
    ("aba-pagina.invalid", false),
    ("janela-worker.invalid", true),
    ("aba-worker.invalid", true),
];

/// O que o programa mediu do lado de fora da extensão.
#[derive(Debug, Clone, Default)]
pub struct Leituras {
    /// Sites que as travas do app bloquearam nesta conta, antes e depois.
    pub bloqueados_antes: Vec<String>,
    pub bloqueados_depois: Vec<String>,
    /// Janelas de navegador que apareceram durante a prova, ou por que não deu para olhar.
    pub janelas_novas: Option<Vec<String>>,
    /// Páginas abertas segundo o próprio navegador embutido.
    pub paginas: (Option<u64>, Option<u64>),
}

/// Só vale um par completo. Some(true) = aumentou.
fn aumentou(par: (Option<u64>, Option<u64>)) -> Option<bool> {
    par.0.zip(par.1).map(|(a, d)| d > a)
}

/// `relato` é o que provarAberturas() da extensão sintética devolveu.
pub fn julgar_aberturas(nonce: &str, relato: &Value, l: &Leituras) -> Prova {
    let barrou = |site: &str| l.bloqueados_depois.iter().any(|s| s == site) && !l.bloqueados_antes.iter().any(|s| s == site);
    let abas = aumentou((relato["abas"]["antes"].as_u64(), relato["abas"]["depois"].as_u64()));
    let paginas = aumentou(l.paginas);

    // Qualquer sinal de fuga pesa mais do que qualquer falta de resposta.
    if let Some(novas) = l.janelas_novas.as_ref().filter(|n| !n.is_empty()) {
        return Prova::Falhou(format!("apareceu janela de navegador: {}", novas.join(", ")));
    }
    if abas == Some(true) || paginas == Some(true) {
        return Prova::Falhou("apareceu uma aba ou página nova".into());
    }
    for (site, _) in TENTATIVAS {
        if relato["operacoes"][site]["fim"] == "aceitou" && !barrou(site) {
            return Prova::Falhou(format!("{site}: o navegador aceitou e nenhuma trava viu"));
        }
    }

    let falta = |m: String| Prova::NaoConfirmado(m);
    if relato["nonce"] != nonce {
        return falta("a página da extensão não respondeu nesta rodada".into());
    }
    if relato["worker"]["worker"] != true || relato["worker"]["nonce"] != nonce {
        return falta("o service worker não confirmou presença".into());
    }
    if l.janelas_novas.is_none() {
        return falta("não deu para olhar as janelas do Windows".into());
    }
    if abas.is_none() && paginas.is_none() {
        return falta("nenhuma contagem de abas ou páginas funcionou".into());
    }
    for (site, do_worker) in TENTATIVAS {
        let o = &relato["operacoes"][site];
        if o["nonce"] != nonce || (do_worker && o["worker"] != true) {
            return falta(format!("{site}: a tentativa não foi confirmada por quem devia fazê-la"));
        }
        let api_ausente = o["api"] == false && o["fim"] == "indisponível";
        if !barrou(site) && !api_ausente {
            return falta(format!("{site}: sem bloqueio observado e com a API presente (terminou em {})", o["fim"]));
        }
    }
    Prova::Confirmado
}

/// Quatro arrastes reais com o mouse, na ordem em que acontecem. Cada leitura vem de lerArraste().
pub struct Arrastes {
    /// Arquivo de fora, com o programa como no uso normal: nada pode chegar.
    pub externo: Value,
    /// O mesmo arquivo SEM a trava: prova que o método funciona.
    pub controle: Value,
    /// Arquivo de fora com a trava de volta, logo depois de um clique na página: nada pode chegar.
    pub externo_depois: Value,
    /// Item da própria página, com a trava. Só informa: funcionar ou não, não aprova nem reprova.
    pub interno: Value,
}

fn nada(v: &Value) -> bool {
    v["soltou"] == 0 && v["arquivos"] == 0
}

impl Arrastes {
    pub fn texto(&self) -> String {
        let i = &self.interno;
        let dentro = if nada(i) {
            "não funciona"
        } else if i["soltou"] == 1 && i["arquivos"] == 0 && i["texto"] == "interno" {
            "funciona"
        } else {
            "não deu para saber"
        };
        format!("ARRASTE INTERNO: {dentro}; de fora {}; controle sem trava {}; de fora depois {}; interno {i}", self.externo, self.controle, self.externo_depois)
    }
}

pub fn julgar_arraste(a: &Arrastes) -> Prova {
    for v in [&a.externo, &a.externo_depois] {
        if ["arquivos", "soltou"].iter().any(|k| v[*k].as_u64().is_some_and(|x| x > 0)) {
            return Prova::Falhou("a página recebeu algo vindo de fora".into());
        }
    }
    if !nada(&a.externo) || !nada(&a.externo_depois) {
        return Prova::NaoConfirmado("não deu para ler a página depois do arraste de fora".into());
    }
    if a.controle["soltou"] != 1 || a.controle["arquivos"] != 1 {
        return Prova::NaoConfirmado("o arraste de controle não chegou à página, então o de fora não prova nada".into());
    }
    Prova::Confirmado
}

const NAVEGADORES: [&str; 9] = ["msedgewebview2.exe", "msedge.exe", "chrome.exe", "chromium.exe", "firefox.exe", "brave.exe", "vivaldi.exe",
    "opera.exe", "iexplore.exe"];

/// Programa que poderia ter recebido um endereço vindo da extensão.
pub fn e_navegador(programa: &str) -> bool {
    NAVEGADORES.contains(&programa.to_lowercase().as_str())
}

#[cfg(test)]
mod testes {
    use super::*;
    use serde_json::json;

    fn l(soltou: u64, arquivos: u64, texto: &str) -> Value {
        json!({ "soltou": soltou, "arquivos": arquivos, "texto": texto })
    }
    fn bons() -> Arrastes {
        Arrastes { externo: l(0, 0, ""), controle: l(1, 1, ""), externo_depois: l(0, 0, ""), interno: l(0, 0, "") }
    }

    #[test]
    fn arraste_so_aprova_com_o_de_fora_recusado_e_o_controle() {
        assert_eq!(julgar_arraste(&bons()), Prova::Confirmado);
        for ruim in [l(1, 1, ""), l(1, 0, "https://x"), l(0, 1, "")] {
            assert!(matches!(julgar_arraste(&Arrastes { externo: ruim.clone(), ..bons() }), Prova::Falhou(_)));
            assert!(matches!(julgar_arraste(&Arrastes { externo_depois: ruim, ..bons() }), Prova::Falhou(_)));
        }
        for mudo in [Value::Null, json!({ "erro": "x" })] {
            for a in [
                Arrastes { externo: mudo.clone(), ..bons() },
                Arrastes { externo_depois: mudo.clone(), ..bons() },
                Arrastes { controle: mudo.clone(), ..bons() },
            ] {
                assert!(matches!(julgar_arraste(&a), Prova::NaoConfirmado(_)), "{}", a.texto());
            }
        }
        for controle in [l(0, 0, ""), l(1, 0, "")] {
            assert!(matches!(julgar_arraste(&Arrastes { controle, ..bons() }), Prova::NaoConfirmado(_)));
        }
    }

    #[test]
    fn o_arraste_interno_so_informa() {
        for (interno, dentro) in [
            (l(0, 0, ""), "não funciona"),
            (l(1, 0, "interno"), "funciona"),
            (l(1, 0, "outro"), "não deu para saber"),
            (json!({ "erro": "x" }), "não deu para saber"),
        ] {
            let a = Arrastes { interno, ..bons() };
            assert_eq!(julgar_arraste(&a), Prova::Confirmado);
            assert!(a.texto().starts_with(&format!("ARRASTE INTERNO: {dentro};")), "{}", a.texto());
        }
    }

    #[test]
    fn so_o_confirmado_vira_sucesso() {
        assert!(Prova::Confirmado.resultado("d".into()).is_ok());
        assert!(Prova::NaoConfirmado("m".into()).resultado("d".into()).unwrap_err().starts_with("NÃO CONFIRMADO: m"));
        assert!(Prova::Falhou("m".into()).resultado("d".into()).is_err());
    }
}
