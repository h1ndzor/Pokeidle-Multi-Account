//! App com relógio, rede e cofre falsos, para os testes dos avisos. Nada aqui chama a internet nem o Windows.
#![allow(dead_code)] // Cada arquivo de teste usa uma parte.
use ponte::avisador::Notificacao;
use ponte::celular::{Despacho, RespostaLeitura};
use ponte::extensoes::{self, ContarNomes};
use ponte::nucleo::{Efeito, Mundo, Nucleo};
use ponte::telas::Tela;
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

/// 24/12/2025, 15:13 em Brasília.
pub const INICIO: u64 = 1_766_600_000_000;

pub const CONTAR: ContarNomes = if cfg!(windows) { |_| Some(1) } else { extensoes::nomes_do_arquivo };

#[derive(Clone)]
pub struct Falso {
    pub relogio: Arc<AtomicU64>,
    pub online: Arc<AtomicBool>,
    /// O Windows consegue cifrar e abrir.
    pub cofre: Arc<AtomicBool>,
    /// O Windows diz que cifrou, mas devolve outra coisa ao abrir.
    pub mente: Arc<AtomicBool>,
    /// Segundos sem ninguém mexer no computador. O maior número: o Windows não responde.
    pub ocioso: Arc<AtomicU64>,
    /// O navegador das contas aceita extensões mesmo sem a /hunt conferida ao abrir. Como no programa, começa em "não".
    pub extensoes: Arc<AtomicBool>,
    /// Pasta de Downloads que o Windows informa.
    pub downloads: Arc<Mutex<Option<String>>>,
    /// O Windows aceita o início com o Windows, e o que foi pedido a ele.
    pub inicio_windows: Arc<AtomicBool>,
    pub inicio_pedidos: Arc<Mutex<Vec<bool>>>,
    /// As alavancas de memória valem. Como no padrão dos testes, começa em "não".
    pub ram: Arc<AtomicBool>,
}
impl Mundo for Falso {
    fn extensoes_desde_o_inicio(&self) -> bool {
        self.extensoes.load(Ordering::SeqCst)
    }
    /// No Windows quem conta os nomes é o programa, que não está aqui.
    fn contar_nomes(&self) -> ContarNomes {
        CONTAR
    }
    fn agora(&self) -> f64 {
        self.relogio.load(Ordering::SeqCst) as f64
    }
    fn mono(&self) -> f64 {
        self.agora()
    }
    fn fuso(&self) -> i32 {
        -180
    }
    fn sorteio(&mut self, n: usize) -> String {
        "0".repeat(n * 2)
    }
    fn online(&self) -> bool {
        self.online.load(Ordering::SeqCst)
    }
    fn ocioso(&self) -> Option<f64> {
        Some(self.ocioso.load(Ordering::SeqCst)).filter(|s| *s != u64::MAX).map(|s| s as f64)
    }
    fn cifrar(&self, claro: &str) -> Option<Vec<u8>> {
        self.cofre.load(Ordering::SeqCst).then(|| claro.bytes().rev().map(|b| b ^ 0xA5).collect())
    }
    fn decifrar(&self, cifrado: &[u8]) -> Option<String> {
        if self.mente.load(Ordering::SeqCst) {
            return Some("outro".into());
        }
        self.cofre.load(Ordering::SeqCst).then(|| String::from_utf8(cifrado.iter().rev().map(|b| b ^ 0xA5).collect()).ok()).flatten()
    }
    fn inicio_windows_suportado(&self) -> bool {
        self.inicio_windows.load(Ordering::SeqCst)
    }
    fn definir_inicio_com_windows(&self, ligado: bool) -> Result<(), String> {
        self.inicio_pedidos.lock().unwrap_or_else(|e| e.into_inner()).push(ligado);
        Ok(())
    }
    fn pasta_downloads(&self) -> Option<String> {
        self.downloads.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }
    fn economia_de_ram(&self) -> bool {
        self.ram.load(Ordering::SeqCst)
    }
}

pub struct App {
    pub n: Nucleo,
    pub mundo: Falso,
    pub pasta: PathBuf,
    /// Efeitos já tirados do núcleo e ainda não olhados pelo teste.
    pub feitos: Vec<Efeito>,
}

impl App {
    pub fn novo(preferencias: Value) -> App {
        static PASTAS: AtomicU32 = AtomicU32::new(0);
        let pasta = std::env::temp_dir().join(format!("ponte-avisos-{}-{}", std::process::id(), PASTAS.fetch_add(1, Ordering::SeqCst)));
        std::fs::create_dir_all(&pasta).unwrap();
        std::fs::write(pasta.join("preferences.json"), preferencias.to_string()).unwrap();
        let mundo = Falso {
            relogio: Arc::new(AtomicU64::new(INICIO)),
            online: Arc::new(AtomicBool::new(true)),
            cofre: Arc::new(AtomicBool::new(true)),
            mente: Arc::default(),
            ocioso: Arc::default(),
            extensoes: Arc::default(),
            downloads: Arc::default(),
            inicio_windows: Arc::default(),
            inicio_pedidos: Arc::default(),
            ram: Arc::default(),
        };
        App { n: Self::abrir(&pasta, &mundo), mundo, pasta, feitos: Vec::new() }
    }

    pub fn abrir(pasta: &std::path::Path, mundo: &Falso) -> Nucleo {
        let mut n = Nucleo::abrir(pasta, "0.1.0", Box::new(mundo.clone()));
        n.janela_medida(1360.0, 900.0);
        for i in 0..4 {
            n.leitura_ligada(i, Ok(()));
            n.conta_pronta(i);
            n.pagina_abriu(i, 200);
        }
        n.tomar_efeitos();
        n
    }

    /// Fecha o app e abre de novo com os mesmos arquivos.
    pub fn reabrir(&mut self) {
        self.n.encerrar();
        self.n = Self::abrir(&self.pasta, &self.mundo);
    }

    /// Adianta o relógio de segundo em segundo, com as batidas do app.
    pub fn passar(&mut self, ms: u64) {
        let mut falta = ms;
        while falta > 0 {
            let passo = falta.min(1_000);
            self.mundo.relogio.fetch_add(passo, Ordering::SeqCst);
            falta -= passo;
            self.n.bater();
            self.colher();
        }
    }

    pub fn colher(&mut self) {
        let novos = self.n.tomar_efeitos();
        for e in &novos {
            if let Efeito::Esconder(esconder) = e {
                self.n.escondeu(*esconder, Ok(())); // Aqui a janela sempre obedece.
            }
        }
        self.feitos.extend(novos);
    }

    pub fn tirar<T>(&mut self, qual: impl Fn(&Efeito) -> Option<T>) -> Vec<T> {
        self.colher();
        let mut saem = Vec::new();
        self.feitos.retain(|e| match qual(e) {
            Some(x) => {
                saem.push(x);
                false
            }
            None => true,
        });
        saem
    }

    pub fn notificacoes(&mut self) -> Vec<Notificacao> {
        self.tirar(|e| if let Efeito::Notificar(n) = e { Some(n.clone()) } else { None })
    }

    /// Título, texto e conta.
    pub fn avisos(&mut self) -> Vec<(String, String, Option<usize>)> {
        self.notificacoes().into_iter().map(|n| (n.titulo, n.texto, n.conta)).collect()
    }

    pub fn respostas(&mut self) -> Vec<(u64, Result<Value, String>)> {
        self.tirar(|e| if let Efeito::Responder { espera, resposta } = e { Some((*espera, resposta.clone())) } else { None })
    }

    /// Pedidos que sairiam pela internet.
    pub fn envios(&mut self) -> Vec<Despacho> {
        self.tirar(|e| if let Efeito::Enviar(d) = e { Some(d.clone()) } else { None })
    }

    pub fn cancelados(&mut self) -> Vec<u64> {
        self.tirar(|e| if let Efeito::CancelarEnvios(f) = e { Some(f.clone()) } else { None }).concat()
    }

    /// Faz o papel do serviço: aceita tudo que estiver saindo, até a fila esvaziar. Devolve os corpos.
    pub fn entregar(&mut self) -> Vec<Value> {
        let mut corpos = Vec::new();
        for _ in 0..60 {
            for d in self.envios() {
                corpos.push(serde_json::from_str(d.pedido.body.as_deref().unwrap()).unwrap());
                self.n.envio_respondido(d.ficha, RespostaLeitura::Http { status: 200, corpo: Vec::new() });
            }
            self.passar(1_000);
        }
        corpos
    }

    pub fn recargas(&mut self) -> Vec<usize> {
        self.tirar(|e| if let Efeito::Recarregar { conta, .. } = e { Some(*conta) } else { None })
    }

    pub fn ui(&mut self, nome: &str, valor: Value) -> Result<Value, String> {
        self.n.comando(Tela::Principal, nome, Some(&valor))
    }

    pub fn sem_valor(&mut self, nome: &str) -> Result<Value, String> {
        self.n.comando(Tela::Principal, nome, None)
    }

    /// Responde todas as consultas pendentes: a conta `i` com `resposta`, as outras com a tela do jogo sem caça.
    pub fn ler(&mut self, i: usize, resposta: Option<Value>) {
        let consulta = |e: &Efeito| if let Efeito::Consultar { conta, ficha, .. } = e { Some((*conta, *ficha)) } else { None };
        let mut fichas = self.tirar(consulta);
        if fichas.is_empty() {
            self.n.comando(Tela::Trilho, "open-section", Some(&json!("summary"))).unwrap();
            fichas = self.tirar(consulta);
        }
        for (conta, ficha) in fichas {
            let texto = if conta == i { resposta.as_ref().map(Value::to_string) } else { Some(pagina(json!({})).to_string()) };
            self.n.consulta(conta, ficha, texto.as_deref());
        }
        self.n.comando(Tela::Trilho, "close-panels", None).unwrap();
    }

    pub fn rede(&mut self, i: usize, metodo: &str, dados: Value) {
        self.n.rede(i, &format!("Network.{metodo}"), &dados.to_string());
    }

    pub fn quadro(&mut self, i: usize, m: Value) {
        self.rede(i, "webSocketFrameReceived", json!({ "requestId": "a", "response": { "opcode": 1, "payloadData": m.to_string() } }));
    }

    pub fn conectar(&mut self, i: usize, estado: Value) {
        self.rede(i, "webSocketCreated", json!({ "requestId": "a", "url": "wss://pokeidle.io/ws" }));
        self.quadro(i, json!({ "t": "welcome", "estado": estado }));
    }

    pub fn shiny(&mut self, i: usize, nome: &str) {
        self.quadro(i, json!({ "t": "batalha", "ev": [{ "k": "capturado", "pokemon": { "nome": nome, "level": 9, "shiny": true } }] }));
    }

    /// Tipo, conta e se ficou em silêncio, do mais novo para o mais velho.
    pub fn atividade(&self) -> Vec<(String, Value, bool)> {
        let e = self.n.estado();
        let lista = e["game"]["recent"].as_array().unwrap().clone();
        lista.into_iter().map(|a| (a["type"].as_str().unwrap().to_string(), a["account"].clone(), a["silenced"] == true)).collect()
    }

    pub fn salvo(&self) -> Value {
        serde_json::from_str(&std::fs::read_to_string(self.pasta.join("preferences.json")).unwrap()).unwrap()
    }

    pub fn registro(&mut self) -> String {
        self.sem_valor("log-read").unwrap().as_str().unwrap().into()
    }

    /// Troca o arquivo de preferências por uma pasta: toda gravação seguinte falha.
    pub fn quebrar_disco(&self) {
        let p = self.pasta.join("preferences.json");
        std::fs::remove_file(&p).unwrap();
        std::fs::create_dir(&p).unwrap();
        std::fs::write(p.join("x"), "").unwrap();
    }
}

impl Drop for App {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.pasta);
    }
}

/// Resposta da página com o jogo aberto.
pub fn pagina(extra: Value) -> Value {
    let mut p = json!({ "inGame": true, "taken": false, "alert": null, "vote": false, "nick": "Ana", "session": null, "purchases": [] });
    p.as_object_mut().unwrap().extend(extra.as_object().unwrap().clone());
    p
}
