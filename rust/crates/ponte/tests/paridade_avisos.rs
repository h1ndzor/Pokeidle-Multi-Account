//! Os mesmos roteiros que os trechos reais de `src/main.js` e `src/monitor.js` receberam (ver `gerar-avisos.cjs`), com as
//! mesmas notificações, os mesmos envios para o celular e a mesma Atividade.
mod apoio;
use apoio::{App, INICIO};
use ponte::celular::RespostaLeitura;
use ponte::nucleo::Efeito;
use serde_json::{json, Value};
use std::sync::atomic::Ordering;

struct Roteiro {
    app: App,
    paginas: [Option<Value>; 4],
    servico: RespostaLeitura,
    notificacoes: Vec<Value>,
    enviados: Vec<Value>,
}

impl Roteiro {
    /// Atende tudo que o núcleo pediu, na hora, como as páginas e o serviço falsos do gerador.
    fn assentar(&mut self) {
        loop {
            let efeitos = self.app.n.tomar_efeitos();
            if efeitos.is_empty() {
                return;
            }
            for e in efeitos {
                match e {
                    Efeito::Consultar { conta, ficha, .. } => {
                        let texto = self.paginas[conta].as_ref().map(Value::to_string);
                        self.app.n.consulta(conta, ficha, texto.as_deref());
                    }
                    Efeito::Notificar(n) => self.notificacoes.push(json!({ "at": self.app.mundo.relogio.load(Ordering::SeqCst), "titulo": n.titulo, "texto": n.texto })),
                    Efeito::Enviar(d) => {
                        self.enviados.push(json!({ "url": d.pedido.url, "corpo": serde_json::from_str::<Value>(d.pedido.body.as_deref().unwrap()).unwrap() }));
                        self.app.n.envio_respondido(d.ficha, self.servico.clone());
                    }
                    _ => {}
                }
            }
        }
    }

    fn fazer(&mut self, p: &Value) {
        let cada = p["cada"].as_u64().unwrap_or(1);
        for _ in 0..p["passar"].as_u64().unwrap_or(0) / cada {
            self.app.mundo.relogio.fetch_add(cada, Ordering::SeqCst);
            self.app.n.bater();
            self.assentar();
        }
        if let Some([i, metodo, dados]) = p["rede"].as_array().map(Vec::as_slice) {
            self.app.rede(i.as_u64().unwrap() as usize, metodo.as_str().unwrap(), dados.clone());
        }
        if let Some([i, pagina]) = p["pagina"].as_array().map(Vec::as_slice) {
            self.paginas[i.as_u64().unwrap() as usize] = Some(pagina.clone()).filter(|v| !v.is_null());
        }
        if let Some([i, boa]) = p["saude"].as_array().map(Vec::as_slice) {
            let i = i.as_u64().unwrap() as usize;
            if boa == true { self.app.n.pagina_abriu(i, 200) } else { self.app.n.pagina_falhou(i, 12) }
        }
        if let Some(online) = p["online"].as_bool() {
            self.app.mundo.online.store(online, Ordering::SeqCst);
        }
        match &p["servico"] {
            Value::Null => {}
            Value::String(_) => self.servico = RespostaLeitura::SemConexao,
            n => self.servico = RespostaLeitura::Http { status: n.as_u64().unwrap() as u16, corpo: Vec::new() },
        }
        if p["resumoAgora"] == true {
            self.app.sem_valor("period-test").unwrap();
        }
        if p["testar"] == true {
            self.app.sem_valor("remote-test").unwrap();
        }
        self.assentar();
    }
}

/// Dentro do mesmo segundo a ordem entre contas não importa; o instante de cada um, sim.
fn em_ordem(lista: &Value) -> Vec<String> {
    let mut v: Vec<String> = lista.as_array().unwrap().iter().map(Value::to_string).collect();
    v.sort();
    v
}

#[test]
fn mesmos_avisos_do_app_atual() {
    let f: Value = serde_json::from_str(include_str!("fixtures/avisos.json")).unwrap();
    assert_eq!(f["inicio"], INICIO);
    let (mut saiu, mut mandou) = (0, 0);
    for r in f["roteiros"].as_array().unwrap() {
        // A fixture foi gravada antes dos lembretes por conta da Torre e do Passe (o gerador nem roda mais neste HEAD);
        // eles têm provas próprias em `lembretes.rs`. Aqui ficam desligados para comparar o resto dos avisos.
        let mut config = r["config"].clone();
        if let Some(o) = config.as_object_mut() {
            o.remove("torreAuto");
            o.insert("torreDia".into(), json!({ "remind": [false, false, false, false] }));
            o.insert("passeRemind".into(), json!([false, false, false, false]));
        }
        let mut x = Roteiro {
            app: App::novo(config),
            paginas: std::array::from_fn(|_| Some(apoio::pagina(json!({})))),
            servico: RespostaLeitura::Http { status: 200, corpo: Vec::new() },
            notificacoes: Vec::new(),
            enviados: Vec::new(),
        };
        x.app.n.bater(); // Começa a contar os intervalos, como o `start()` do JS.
        x.assentar();
        let mut ultimo = Value::Null;
        for (k, p) in r["passos"].as_array().unwrap().iter().enumerate() {
            let onde = format!("{} passo {k}: {}", r["nome"], p.as_object().unwrap().iter().filter(|(k, _)| *k != "ver").map(|(k, v)| format!("{k}={v}")).collect::<String>());
            x.fazer(p);
            let ver = &p["ver"];
            assert_eq!(em_ordem(&Value::from(std::mem::take(&mut x.notificacoes))), em_ordem(&ver["notificacoes"]), "notificações em {onde}");
            assert_eq!(em_ordem(&Value::from(std::mem::take(&mut x.enviados))), em_ordem(&ver["enviados"]), "envios em {onde}");
            if ver["igual"] != true {
                ultimo = ver.clone();
            }
            let e = x.app.n.estado();
            assert_eq!(em_ordem(&e["game"]["recent"]), em_ordem(&ultimo["recentes"]), "Atividade em {onde}");
            let c = x.app.n.config();
            assert_eq!(json!({ "ok": e["remote"]["status"]["ok"], "text": e["remote"]["status"]["text"] }), ultimo["situacao"], "situação em {onde}");
            assert_eq!((&c["votedAt"], json!([c["estoqueResumoAt"], c["estoqueResumoTentativaEm"]])), (&ultimo["votedAt"], ultimo["resumo"].clone()), "{onde}");
            saiu += ver["notificacoes"].as_array().unwrap().len();
            mandou += ver["enviados"].as_array().unwrap().len();
        }
    }
    assert!(saiu > 80 && mandou > 100, "{saiu} {mandou}");
}
