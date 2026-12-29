//! Conversa por linhas de JSON, para conferir as telas reais num navegador comum sem o Tauri
//! (ver rust/app/ci/telas.test.cjs): lê `{tela, nome, valor?}` e responde `{ok|erro, efeitos, telas}`.
//! `{medida: {todos: [[pid, cpuMs, MB]], contas: [pid]}}` faz o papel dos contadores do Windows (`null` = não informou).
//! `{conta, rede: [metodo, dados]}` e `{conta, consulta}` fazem o papel da página do jogo; `{passar}` adianta o relógio.
//! `{recusar: "motivo"}` faz o Windows recusar a bandeja e o "manter acordado" daí em diante (`null` = volta a aceitar).
//! `{mostrar: true}` é o clique no ícone da bandeja, e `{bater: true}`, a volta que o app dá a cada segundo.
//! A primeira linha traz o texto que o app roda na página (`consulta`), para sonda.test.cjs rodá-lo.
use ponte::catalogo::{NAO_DISPONIVEL, PROIBIDO};
use ponte::celular::RespostaLeitura;
use ponte::extensoes::{self, Origem};
use ponte::leitura::CONSULTA;
use ponte::nucleo::{Efeito, Escolha, Mundo, Nucleo};
use ponte::telas::Tela;
use ponte::uso::{Processo, Processos, Tempo};
use serde_json::{json, Value};
use std::io::{stdin, stdout, BufRead, Write};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;

struct Agora(u64, Arc<AtomicU64>);
impl Mundo for Agora {
    fn agora(&self) -> f64 {
        std::time::UNIX_EPOCH.elapsed().map_or(0.0, |d| d.as_millis() as f64) + self.1.load(Ordering::SeqCst) as f64
    }
    fn mono(&self) -> f64 {
        self.agora()
    }
    fn fuso(&self) -> i32 {
        -180
    }
    fn sorteio(&mut self, n: usize) -> String {
        self.0 += 1;
        format!("{:0>1$}", self.0, n * 2)
    }
    /// Cofre de faz de conta: só embaralha, para o teste ver que o valor claro não chega ao arquivo.
    fn cifrar(&self, claro: &str) -> Option<Vec<u8>> {
        Some(claro.bytes().rev().map(|b| b ^ 0xA5).collect())
    }
    fn decifrar(&self, cifrado: &[u8]) -> Option<String> {
        String::from_utf8(cifrado.iter().rev().map(|b| b ^ 0xA5).collect()).ok()
    }
}

fn main() {
    let pasta = std::env::args().nth(1).expect("uso: falar <pasta de dados>");
    let adiante = Arc::new(AtomicU64::new(0));
    let mut n = Nucleo::abrir(pasta.as_ref(), "0.1.0", Box::new(Agora(0, adiante.clone())));
    n.janela_medida(1360.0, 900.0);
    for i in 0..4 {
        n.leitura_ligada(i, Ok(()));
        n.conta_pronta(i);
        n.pagina_abriu(i, 200);
    }
    let responder = |v: Value| {
        println!("{v}");
        let _ = stdout().flush();
    };
    responder(json!({ "naoDisponivel": NAO_DISPONIVEL, "proibido": PROIBIDO, "consulta": CONSULTA }));
    let mut recusa: Option<String> = None;
    for linha in stdin().lock().lines() {
        let p: Value = serde_json::from_str(&linha.expect("linha")).expect("JSON");
        let i = p["conta"].as_u64().unwrap_or(0) as usize;
        let r = match Tela::de_rotulo(p["tela"].as_str().unwrap_or_default()) {
            _ if p["passar"].is_u64() => {
                adiante.fetch_add(p["passar"].as_u64().unwrap_or(0), Ordering::SeqCst);
                Ok(Value::Null)
            }
            _ if p["rede"].is_array() => {
                n.rede(i, p["rede"][0].as_str().unwrap_or_default(), &p["rede"][1].to_string());
                Ok(Value::Null)
            }
            _ if p["mostrar"] == true => {
                n.pedir_janela();
                Ok(Value::Null)
            }
            _ if p["bater"] == true => {
                n.bater();
                Ok(Value::Null)
            }
            _ if p.get("recusar").is_some() => {
                recusa = p["recusar"].as_str().map(String::from);
                Ok(Value::Null)
            }
            // `null` também vale: é o que chega quando a consulta dá erro dentro da página.
            _ if p.get("consulta").is_some() => {
                n.bater();
                adiante.fetch_add(20_000, Ordering::SeqCst); // A primeira batida só começa a contar.
                n.bater();
                for e in n.tomar_efeitos() {
                    if let Efeito::Consultar { conta, ficha, .. } = e {
                        n.consulta(conta, ficha, (conta == i).then(|| p["consulta"].to_string()).as_deref());
                    }
                }
                n.leitura_ligada(i, Ok(())); // Pede a publicação que tomar_efeitos() levou.
                Ok(Value::Null)
            }
            _ if p["medida"].is_object() => {
                let lista = p["medida"]["todos"].as_array().into_iter().flatten();
                let todos = lista.map(|x| Processo { pid: x[0].as_u64().unwrap_or(0) as u32, tempo: x[1].as_f64().map(|cpu_ms| Tempo { criado: 1, cpu_ms }), memoria: x[2].as_u64().map(|mb| mb << 20) });
                let contas = [0, 1, 2, 3].map(|i| p["medida"]["contas"][i].as_u64().map(|pid| pid as u32));
                n.medida(Ok((Processos { todos: todos.collect(), contas }, Vec::new(), None)), 4);
                Ok(Value::Null)
            }
            Some(t) => n.comando(t, p["nome"].as_str().unwrap_or_default(), p.get("valor")),
            None => Err("tela desconhecida".into()),
        };
        let mut efeitos = n.tomar_efeitos();
        // Faz o papel da pessoa na janela de salvar: aceita o nome sugerido, na pasta de dados.
        let nome = efeitos.iter().find_map(|e| if let Efeito::EscolherArquivo { operacao, dialogo } = e { Some((*operacao, dialogo.caminho_padrao.clone())) } else { None });
        let r = match nome {
            Some((operacao, nome)) => n.exportar(operacao, Ok(Escolha { cancelado: false, caminho: Some(format!("{pasta}/{nome}")) })),
            None => r,
        };
        // E o do Windows e dos serviços de aviso: toda notificação aparece, todo envio é aceito, e a tela que esperava recebe.
        let esperava = n.tomar_espera();
        let (mut r, mut novos) = (r, efeitos.clone());
        while !novos.is_empty() {
            for e in std::mem::take(&mut novos) {
                match e {
                    Efeito::ManterAcordado(ligado) => n.manter_acordado_resultado(ligado, recusa.clone().map_or(Ok(()), Err)),
                    Efeito::Bandeja(ligada) => n.bandeja_resultado(ligada, recusa.clone().map_or(Ok(()), Err)),
                    // Os navegadores instalados são os da pasta de dados, e ninguém escolhe pasta nenhuma.
                    Efeito::PrepararExtensao { operacao, qual, escolher } => {
                        let env = |nome: &str| Some(format!("{pasta}/navegadores/{nome}"));
                        let copiar = || extensoes::preparar(pasta.as_ref(), qual, Origem::Navegador, &env, extensoes::nomes_do_arquivo).map(Box::new);
                        n.extensao_preparada(operacao, (!escolher).then(copiar).transpose());
                    }
                    Efeito::AcertarExtensoes { conta, pastas, recarregar } => {
                        let quais: Vec<_> = pastas.iter().map(|p| p.0).collect();
                        let r = quais.iter().map(|_| recusa.clone().map_or(Ok(()), Err)).collect();
                        n.extensoes_acertadas(conta, &quais, recarregar, Ok(r));
                    }
                    Efeito::TrocarExtensao(qual) => n.trocar_extensao(qual),
                    Efeito::ConcluirExtensao(qual) => n.concluir_extensao(qual),
                    Efeito::ApagarExtensao(qual) => n.apagar_extensao(qual),
                    Efeito::Notificar(x) => n.notificacao_mostrada(x.espera, Ok(())),
                    Efeito::Esconder(esconder) => n.escondeu(esconder, Ok(())),
                    Efeito::Enviar(d) => {
                        let corpo = if d.pedido.json { "{}" } else { r#"{"result":[{"message":{"chat":{"id":777888}}}]}"# };
                        n.envio_respondido(d.ficha, RespostaLeitura::Http { status: 200, corpo: corpo.into() });
                    }
                    Efeito::Responder { espera, resposta } if Some(espera) == esperava => r = resposta,
                    _ => {}
                }
            }
            novos = n.tomar_efeitos();
            efeitos.extend(novos.iter().filter(|e| !matches!(e, Efeito::Responder { .. })).cloned());
        }
        let r = n.resposta_depois_dos_efeitos(r); // Como o `atender` do app: só depois de aplicar tudo.
        efeitos.retain(|e| {
            if let Efeito::Consultar { conta, ficha, .. } = *e {
                n.consulta(conta, ficha, None); // Aqui não há página para responder sozinha.
            }
            !matches!(e, Efeito::Consultar { .. } | Efeito::Medir)
        });
        let efeitos: Vec<String> = efeitos.iter().map(|e| format!("{e:?}")).collect();
        let telas: serde_json::Map<String, Value> = Tela::todas().map(|t| (t.rotulo().to_string(), n.publicacao(t))).collect();
        responder(match r {
            Ok(v) => json!({ "ok": v, "efeitos": efeitos, "telas": telas }),
            Err(e) => json!({ "erro": e, "efeitos": efeitos, "telas": telas }),
        });
    }
}
