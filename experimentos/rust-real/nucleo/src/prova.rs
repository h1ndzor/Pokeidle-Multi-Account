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

/// Seis arrastes reais com o mouse, na ordem em que acontecem. Cada leitura vem de lerArraste().
pub struct Arrastes {
    /// Arquivo de fora, com o programa como no uso normal: nada pode chegar.
    pub externo: Value,
    /// O mesmo arquivo SEM a trava: prova que o método de fora funciona.
    pub controle_externo: Value,
    /// Item da própria página SEM a trava: prova que o mouse simulado arrasta dentro da página.
    pub controle_interno: Value,
    /// Item da própria página com a trava sempre fechada (porta.rs em pausa). Só diz a causa; não aprova nem reprova.
    pub interno_so_trava: Value,
    /// Item da própria página, com o programa como no uso normal: precisa funcionar.
    pub interno: Value,
    /// Arquivo de fora logo depois do arraste interno e de um clique na página: nada pode chegar.
    pub externo_depois: Value,
}

fn chegou(v: &Value, arquivos: u64, texto: Option<&str>) -> bool {
    v["soltou"] == 1 && v["arquivos"] == arquivos && texto.is_none_or(|t| v["texto"] == t)
}

fn nada(v: &Value) -> bool {
    v["soltou"] == 0 && v["arquivos"] == 0
}

impl Arrastes {
    /// Quem impede o arraste interno: a trava ou o mouse simulado da CI?
    pub fn causa(&self) -> &'static str {
        let item = |v| chegou(v, 0, Some("interno"));
        match (item(&self.controle_interno), item(&self.interno_so_trava)) {
            (true, true) => "a trava sempre fechada NÃO impede o arraste interno",
            (true, false) if nada(&self.interno_so_trava) => "a trava sempre fechada impede o arraste interno",
            (false, _) if nada(&self.controle_interno) => "o mouse simulado não arrasta dentro da página nem sem a trava",
            _ => "não deu para saber",
        }
    }

    pub fn texto(&self) -> String {
        format!(
            "CAUSA: {}; de fora {}; controle de fora sem trava {}; controle interno sem trava {}; interno só com a trava {}; interno {}; de fora depois {}",
            self.causa(), self.externo, self.controle_externo, self.controle_interno, self.interno_so_trava, self.interno, self.externo_depois
        )
    }
}

pub fn julgar_arraste(a: &Arrastes) -> Prova {
    for v in [&a.externo, &a.externo_depois] {
        if ["arquivos", "soltou"].iter().any(|k| v[*k].as_u64().is_some_and(|x| x > 0)) {
            return Prova::Falhou("a página recebeu algo vindo de fora".into());
        }
    }
    let falta = |m: &str| Prova::NaoConfirmado(m.into());
    if !nada(&a.externo) || !nada(&a.externo_depois) {
        return falta("não deu para ler a página depois do arraste de fora");
    }
    if !chegou(&a.controle_externo, 1, None) {
        return falta("o arraste de controle não chegou à página, então o de fora não prova nada");
    }
    if !chegou(&a.controle_interno, 0, Some("interno")) {
        return falta("o arraste interno não funcionou nem sem a trava, então o método não prova nada");
    }
    if nada(&a.interno) {
        return Prova::Falhou("o arraste dentro da página não funciona com o programa no uso normal".into());
    }
    if !chegou(&a.interno, 0, Some("interno")) {
        return falta("não deu para ler a página depois do arraste interno");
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
        let (nada, arquivo, item) = (l(0, 0, ""), l(1, 1, ""), l(1, 0, "interno"));
        Arrastes { externo: nada.clone(), controle_externo: arquivo, controle_interno: item.clone(), interno_so_trava: nada.clone(), interno: item, externo_depois: nada }
    }

    #[test]
    fn arraste_so_aprova_com_os_controles_e_o_interno() {
        assert_eq!(julgar_arraste(&bons()), Prova::Confirmado);
        assert_eq!(julgar_arraste(&Arrastes { interno_so_trava: l(1, 0, "interno"), ..bons() }), Prova::Confirmado);
        for ruim in [l(1, 1, ""), l(1, 0, "https://x"), l(0, 1, "")] {
            assert!(matches!(julgar_arraste(&Arrastes { externo: ruim.clone(), ..bons() }), Prova::Falhou(_)));
            assert!(matches!(julgar_arraste(&Arrastes { externo_depois: ruim, ..bons() }), Prova::Falhou(_)));
        }
        assert!(matches!(julgar_arraste(&Arrastes { interno: l(0, 0, ""), ..bons() }), Prova::Falhou(_)));
        let erro = json!({ "erro": "x" });
        for a in [
            Arrastes { externo: Value::Null, ..bons() },
            Arrastes { externo_depois: erro.clone(), ..bons() },
            Arrastes { controle_externo: l(0, 0, ""), ..bons() },
            Arrastes { controle_externo: erro.clone(), ..bons() },
            Arrastes { controle_interno: l(0, 0, ""), ..bons() },
            Arrastes { controle_interno: l(1, 1, "interno"), ..bons() },
            Arrastes { interno: erro, ..bons() },
            Arrastes { interno: l(1, 1, ""), ..bons() },
            Arrastes { interno: l(1, 0, "outro"), ..bons() },
        ] {
            assert!(matches!(julgar_arraste(&a), Prova::NaoConfirmado(_)), "{}", a.texto());
        }
    }

    #[test]
    fn a_causa_so_sai_com_leitura_de_verdade() {
        let causa = |controle_interno, interno_so_trava| Arrastes { controle_interno, interno_so_trava, ..bons() }.causa();
        let (nada, item) = (l(0, 0, ""), l(1, 0, "interno"));
        assert_eq!(causa(item.clone(), nada.clone()), "a trava sempre fechada impede o arraste interno");
        assert_eq!(causa(item.clone(), item.clone()), "a trava sempre fechada NÃO impede o arraste interno");
        assert_eq!(causa(nada.clone(), nada), "o mouse simulado não arrasta dentro da página nem sem a trava");
        assert_eq!(causa(item, Value::Null), "não deu para saber");
        assert_eq!(causa(Value::Null, Value::Null), "não deu para saber");
    }

    #[test]
    fn so_o_confirmado_vira_sucesso() {
        assert!(Prova::Confirmado.resultado("d".into()).is_ok());
        assert!(Prova::NaoConfirmado("m".into()).resultado("d".into()).unwrap_err().starts_with("NÃO CONFIRMADO: m"));
        assert!(Prova::Falhou("m".into()).resultado("d".into()).is_err());
    }
}
