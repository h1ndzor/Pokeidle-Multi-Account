mod comum;
use comum::*;
use dados::estoque::{Leitor, Leitores};
use dados::estoque_monitor::*;
use dados::js::Js;
use std::cell::RefCell;

/// Contrato de teste: entrega o que a fixture diz e registra o que foi consultado.
struct Contrato<'a> {
    dados: &'a Js,
    chamadas: &'a RefCell<Vec<String>>,
}

impl Contrato<'_> {
    fn consulta(&self, nome: &str) -> Result<bool, ()> {
        self.chamadas.borrow_mut().push(nome.to_string());
        match campo(self.dados, nome) {
            Js::Str(s) if s == "erro" => Err(()),
            // destinoOk: só `false` bloqueia; silenciado: só `true` silencia.
            v if nome == "destinoOk" => Ok(*v != Js::Bool(false)),
            v => Ok(*v == Js::Bool(true)),
        }
    }
}

impl Resumo for Contrato<'_> {
    fn ligado(&self) -> bool {
        *campo(self.dados, "ligado") == Js::Bool(true)
    }
    fn ultimo(&self) -> Option<f64> {
        campo(self.dados, "ultimo").as_num()
    }
    fn pendente_em(&self) -> Option<f64> {
        campo(self.dados, "pendenteEm").as_num()
    }
    fn em_voo(&self) -> bool {
        campo(self.dados, "emVoo").truthy()
    }
    fn destino_ok(&self) -> Result<bool, ()> {
        self.consulta("destinoOk")
    }
    fn silenciado(&self) -> Result<bool, ()> {
        self.consulta("silenciado")
    }
    fn marcar_tentativa(&mut self, ts: f64) -> Option<u64> {
        self.chamadas.borrow_mut().push(format!("marcar:{}", dados::js::numero(ts)));
        campo(self.dados, "token").as_num().map(|t| t as u64)
    }
}

/// Os mesmos leitores próprios do gerador (bolas ainda não tem leitor confirmado).
fn leitores_com_bolas() -> Leitores {
    let qtd = |id: &str, v: Option<&Js>| {
        Js::obj([("id", id.into()), ("qtd", v.cloned().unwrap_or_default())])
    };
    let bolas: Leitor = Box::new(move |l: &Js, _: &Js| {
        let itens = vec![qtd("2", l.get("1")), Js::obj([("id", "1".into()), ("qtd", 3.0.into())])];
        Js::obj([("ativo", true.into()), ("itens", Js::Arr(itens))])
    });
    let pocoes: Leitor = Box::new(move |l: &Js, a: &Js| {
        let ativo = a.get("autoPotion") == Some(&Js::Bool(true));
        Js::obj([("ativo", ativo.into()), ("itens", Js::Arr(vec![qtd("10", l.get("10"))]))])
    });
    Leitores([Some(bolas), Some(pocoes), None])
}

fn textos(v: &[String]) -> Js {
    Js::Arr(v.iter().map(|s| s.as_str().into()).collect())
}

#[test]
fn roteiros_em_sequencia() {
    let f = fixture(include_str!("fixtures/estoque_monitor.json"));
    let (mut leituras, mut resumos) = (0, 0);
    for (n, roteiro) in lista(&f, "roteiros").iter().enumerate() {
        let mut conta = if campo(roteiro, "comBolas").truthy() {
            Estoque::com_leitores(leitores_com_bolas())
        } else {
            Estoque::default()
        };
        for (i, passo) in lista(roteiro, "passos").iter().enumerate() {
            let onde = format!("roteiro {n} passo {i}");
            let agora = relogio(campo(passo, "agora"));
            let entrada = passo.get("entrada").filter(|e| **e != Js::Null);
            match texto(campo(passo, "op")) {
                "resultado" => {
                    let mut confirmados = Vec::new();
                    conta.resultado_resumo(campo(passo, "ok").truthy(), agora, |token, ok, quando| {
                        confirmados.push(Js::Arr(vec![(token as f64).into(), ok.into(), quando.into()]));
                    });
                    igual(&Js::Arr(confirmados), campo(passo, "confirmados"), &onde);
                }
                "painel" => igual(&conta.painel(entrada, agora).para_js(), campo(passo, "painel"), &onde),
                _ => {
                    let chamadas = RefCell::new(Vec::new());
                    let dados = campo(passo, "resumo");
                    let mut contrato = Contrato { dados, chamadas: &chamadas };
                    let resumo: Option<&mut dyn Resumo> = if *dados == Js::Null { None } else { Some(&mut contrato) };
                    let mensagens = conta.ler(entrada, agora, campo(passo, "ligado").truthy(), resumo);
                    igual(&textos(&mensagens), campo(passo, "mensagens"), &onde);
                    igual(&conta.tentativa_resumo().map(|t| t as f64).into(), campo(passo, "token"), &onde);
                    igual(&textos(&chamadas.borrow()), campo(passo, "chamadas"), &onde);
                    igual(&conta.painel(entrada, agora).para_js(), campo(passo, "painel"), &onde);
                    leituras += 1;
                    resumos += i32::from(mensagens.iter().any(|m| m.starts_with("Estoque — ")));
                }
            }
        }
    }
    assert!(leituras >= 600 && resumos >= 30, "{leituras} leituras, {resumos} resumos");
}

#[test]
fn ausencia_nao_e_zero_e_dado_velho_nao_volta() {
    let mut conta = Estoque::default();
    let entrada = |itens: &str| {
        Js::parse(&format!(r#"{{"sessao":1,{itens}"automation":{{"autoPotion":true,"potionIds":[10]}}}}"#)).unwrap()
    };
    let zerado = entrada(r#""items":{"10":0},"#);
    conta.ler(Some(&zerado), 1000.0, false, None);
    assert!(conta.painel(Some(&zerado), 1000.0).alerta);
    for outra in [entrada(""), entrada(r#""items":{"10":50},"#)] {
        let p = conta.painel(Some(&outra), 2000.0);
        assert!(!p.grupos[1].disponivel && !p.alerta);
    }
    conta.ler(Some(&entrada(r#""items":{},"#)), 3000.0, false, None);
    assert!(!conta.painel(Some(&entrada(r#""items":{},"#)), 3000.0).grupos[1].disponivel);
}
