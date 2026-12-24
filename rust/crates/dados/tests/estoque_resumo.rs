mod comum;
use comum::*;
use dados::estoque_monitor::{Estoque, Resumo};
use dados::estoque_resumo::{Persistencia, ResumoEstoque};
use dados::js::Js;

/// "Disco" em memória no formato do preferences.json, com falha sob comando.
#[derive(Default)]
struct Disco {
    falha: bool,
    gravado: Option<Js>,
    avisos: Vec<String>,
}

impl Persistencia for Disco {
    fn gravar(&mut self, prefs: &Js) -> Result<(), ()> {
        if self.falha {
            return Err(());
        }
        self.gravado = Some(prefs.clone());
        Ok(())
    }
    fn avisar(&mut self, aviso: &str) {
        self.avisos.push(aviso.to_string());
    }
}

#[test]
fn sequencias_com_falha_de_disco_e_reinicio() {
    let f = fixture(include_str!("fixtures/estoque_resumo.json"));
    let mut passos = 0;
    for (n, roteiro) in lista(&f, "roteiros").iter().enumerate() {
        // Lê o preferences.json gravado pelo JS.
        let mut prefs = Js::parse(texto(campo(roteiro, "inicial"))).unwrap();
        let mut store = ResumoEstoque::default();
        let mut tokens: Vec<u64> = Vec::new();
        for (i, passo) in lista(roteiro, "passos").iter().enumerate() {
            let onde = format!("roteiro {n} passo {i}");
            let mut disco = Disco { falha: campo(passo, "falha").truthy(), ..Disco::default() };
            let id = num(campo(passo, "id")) as i64;
            match texto(campo(passo, "op")) {
                "marcar" => {
                    let token = store.marcar_tentativa(&mut prefs, id, relogio(campo(passo, "ts")), &mut disco);
                    let ordem = token.map(|t| {
                        tokens.push(t);
                        (tokens.len() - 1) as f64
                    });
                    igual(&ordem.into(), campo(passo, "token"), &onde);
                }
                "confirmar" => {
                    let token = campo(passo, "token").as_num().map(|k| tokens[k as usize]);
                    let ok = campo(passo, "ok").truthy();
                    let agora = relogio(campo(passo, "agora"));
                    let resolvido = store.confirmar(&mut prefs, id, token, ok, agora, &mut disco);
                    igual(&resolvido.into(), campo(passo, "resolvido"), &onde);
                }
                "consultar" => {
                    let esperado = campo(passo, "contrato");
                    let ultimo_de = store.ultimo_de(&prefs, id);
                    let pendente_de = store.pendente_de(&prefs, id);
                    let vivo = store.em_voo(id);
                    let c = store.contrato(&mut prefs, id, &mut disco);
                    let obtido = Js::obj([
                        ("ultimo", c.ultimo().into()),
                        ("pendenteEm", c.pendente_em().into()),
                        ("emVoo", c.em_voo().into()),
                        ("ultimoDe", ultimo_de.into()),
                        ("pendenteDe", pendente_de.into()),
                        ("vivo", vivo.into()),
                    ]);
                    igual(&obtido, esperado, &onde);
                }
                _ => {
                    prefs = Js::parse(&prefs.stringify()).unwrap();
                    store = ResumoEstoque::default();
                }
            }
            assert_eq!(prefs.stringify(), texto(campo(passo, "prefs")), "{onde}");
            // O que iria para o arquivo é o mesmo conteúdo que o JS gravaria.
            let gravado = campo(passo, "gravado").as_str().map(|t| Js::parse(t).unwrap().stringify());
            assert_eq!(disco.gravado.map(|g| g.stringify()), gravado, "{onde}");
            igual(&Js::Arr(disco.avisos.iter().map(|a| a.as_str().into()).collect()), campo(passo, "avisos"), &onde);
            passos += 1;
        }
    }
    assert!(passos >= 1000);
}

#[test]
fn monitor_e_controle_juntos() {
    let f = fixture(include_str!("fixtures/estoque_resumo.json"));
    let mut enviados = 0;
    for (n, roteiro) in lista(&f, "conjuntos").iter().enumerate() {
        let id = num(campo(roteiro, "id")) as i64;
        let mut prefs = Js::parse(texto(campo(roteiro, "inicial"))).unwrap();
        let mut store = ResumoEstoque::default();
        let mut monitor = Estoque::default();
        for (i, passo) in lista(roteiro, "passos").iter().enumerate() {
            let agora = num(campo(passo, "agora"));
            if passo.get("reiniciou").is_some() {
                prefs = Js::parse(&prefs.stringify()).unwrap();
                store = ResumoEstoque::default();
                monitor = Estoque::default();
            }
            let mut disco = Disco { falha: campo(passo, "falha").truthy(), ..Disco::default() };
            let mensagens = {
                let mut contrato = store.contrato(&mut prefs, id, &mut disco);
                contrato.ligado = true;
                contrato.destino_ok = Ok(campo(passo, "destinoOk").truthy());
                contrato.silenciado = Ok(campo(passo, "silenciado").truthy());
                monitor.ler(Some(campo(passo, "entrada")), agora, false, Some(&mut contrato))
            };
            enviados += mensagens.len();
            let obtidas = Js::Arr(mensagens.into_iter().map(Js::from).collect());
            igual(&obtidas, campo(passo, "mensagens"), &format!("conjunto {n} passo {i}"));
            if let Some(ok) = campo(passo, "resultado").as_bool() {
                monitor.resultado_resumo(ok, agora + 2000.0, |token, ok, quando| {
                    store.confirmar(&mut prefs, id, Some(token), ok, quando, &mut disco);
                });
            }
            assert_eq!(prefs.stringify(), texto(campo(passo, "prefs")), "conjunto {n} passo {i}");
        }
    }
    assert!(enviados >= 30, "{enviados}");
}
