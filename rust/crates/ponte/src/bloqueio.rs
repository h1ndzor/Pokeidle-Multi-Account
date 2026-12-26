//! Senha do app (`src/password-lock.js` e a parte do bloqueio de `src/main.js`). A política é de `preferencias::bloqueio`;
//! aqui ficam o arquivo, o sorteio e o que muda no app travado: só a tela de desbloqueio aparece, só ela é atendida, e
//! nada com nome ou número das contas sai em aviso, título ou celular. As contas continuam jogando, sem som.
//! A senha chega no pedido e morre nele: nunca vai para registro, erro, efeito ou estado.
use crate::disco::{codigo, Disco};
use crate::js::{para_js, sim};
use crate::nucleo::{Efeito, Nucleo, CONTAS};
use crate::telas::Tela;
use preferencias::bloqueio::{Bloqueio, Cofre, Erro, Pedido};
use preferencias::gravacao::{DiscoGravacao, ErroDisco};
use preferencias::senha;
use regras::command_guard;
use remoto::cripto::sortear;
use serde_json::{json, Value};
use std::path::Path;

pub const ARQUIVO: &str = "password-lock.json";
pub(crate) const BLOQUEADO: &str = "Aplicativo bloqueado.";

/// Disco, sorteio e conta de verdade. O relógio é acertado antes de cada uso.
#[derive(Default)]
pub(crate) struct CofreDoApp {
    agora: f64,
    /// Linhas para o registro. São textos fixos da política, sem nada do que a pessoa digitou.
    recados: Vec<String>,
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

impl Cofre for CofreDoApp {
    fn ler(&mut self, arquivo: &str) -> Result<Vec<u8>, ErroDisco> {
        std::fs::read(arquivo).map_err(|e| ErroDisco::novo(&codigo(&e)))
    }
    fn gravar_novo(&mut self, arquivo: &str, dados: &[u8]) -> Result<(), ErroDisco> {
        let mut f = Disco.criar_exclusivo(arquivo)?;
        let escrito = Disco.escrever(&mut f, dados);
        // Ao contrário do app atual, um temporário que não serviu não fica para trás com o hash dentro.
        Disco.fechar(f).and(escrito).inspect_err(|_| drop(Disco.remover(arquivo)))
    }
    fn renomear(&mut self, de: &str, para: &str) -> Result<(), ErroDisco> {
        Disco.renomear(de, para).inspect_err(|_| drop(Disco.remover(de)))
    }
    fn apagar(&mut self, arquivo: &str) -> Result<(), ErroDisco> {
        Disco.remover(arquivo)
    }
    fn agora(&mut self) -> f64 {
        self.agora
    }
    fn uuid(&mut self) -> String {
        // Só um nome de arquivo: repetido, a criação exclusiva recusa.
        sortear(16).map_or_else(|| format!("{:.0}", self.agora), |b| hex(&b))
    }
    fn sal(&mut self) -> Option<String> {
        sortear(16).map(|b| hex(&b))
    }
    fn derivar(&mut self, senha: &str, sal: &str) -> Option<[u8; 32]> {
        senha::derivar(senha, sal)
    }
    fn registrar(&mut self, mensagem: &str) {
        self.recados.push(mensagem.into());
    }
}

/// Lê o `password-lock.json` da pasta. Qualquer coisa que não seja a ausência do arquivo abre travado.
pub(crate) fn abrir(pasta: &Path) -> Bloqueio<CofreDoApp> {
    Bloqueio::abrir(&pasta.join(ARQUIVO).to_string_lossy(), CofreDoApp::default())
}

impl Nucleo {
    /// O app está travado pela senha?
    pub fn bloqueado(&self) -> bool {
        self.bloqueio.locked()
    }

    /// O que a tela de Ajustes mostra (`gate.state()`).
    pub(crate) fn estado_do_bloqueio(&self) -> Value {
        let (ligado, minutos) = self.bloqueio.state();
        json!({ "enabled": ligado, "minutes": minutos as i64 })
    }

    fn com_o_bloqueio(&mut self, f: impl FnOnce(&mut Bloqueio<CofreDoApp>) -> Result<(), Erro>) -> Result<(), String> {
        self.bloqueio.cofre.agora = self.mundo.agora();
        let r = f(&mut self.bloqueio);
        self.anotar_bloqueio();
        r.map_err(|e| match e {
            Erro::Recusa(texto) => texto,
            Erro::Disco(e) => {
                let texto = format!("Não foi possível gravar o bloqueio por senha ({}).", e.codigo.unwrap_or_else(|| "EIO".into()));
                self.anotar("erro", "bloqueio", &texto);
                texto
            }
        })
    }

    pub(crate) fn anotar_bloqueio(&mut self) {
        for recado in std::mem::take(&mut self.bloqueio.cofre.recados) {
            self.anotar("info", "bloqueio", &recado);
        }
    }

    /// Travado, só a tela de desbloqueio é atendida, e só para dois pedidos.
    pub(crate) fn comando_travado(&mut self, tela: Tela, nome: &str, valor: Option<&Value>) -> Result<Value, String> {
        if tela != Tela::Bloqueio || !command_guard::allowed("lock", &nome.into(), valor, true) {
            return Err(BLOQUEADO.into());
        }
        if nome == "state" {
            return Ok(self.estado());
        }
        let senha = valor.map(para_js);
        self.com_o_bloqueio(|b| b.unlock(senha.as_ref()))?;
        for i in (0..CONTAS).filter(|&i| self.conta_aberta(i)).collect::<Vec<_>>() {
            self.pedir(Efeito::Som { conta: i, mudo: sim(&self.config["muted"][i]) });
        }
        self.mudou_a_tela();
        self.pedir(Efeito::FocarTela(Tela::Principal));
        Ok(Value::Null)
    }

    /// `password-save`, `password-remove` e `password-now`, pelos Ajustes.
    pub(crate) fn da_senha(&mut self, nome: &str, valor: Option<&Value>) -> Result<Value, String> {
        if !command_guard::allowed("ui", &nome.into(), valor, false) {
            return Err("Valor inválido".into());
        }
        if nome == "password-now" {
            if self.bloqueio.lock() {
                self.travou();
            }
            return Ok(self.estado_do_bloqueio());
        }
        let v = valor.map(para_js).unwrap_or_default();
        let salvar = nome == "password-save";
        let acao = if salvar { "save" } else { "remove" }.into();
        self.com_o_bloqueio(|b| {
            b.update(Pedido { action: Some(&acao), current: v.get("current"), password: v.get("password"), confirmation: v.get("confirmation"), minutes: v.get("minutes") })
        })?;
        self.anotar("info", "bloqueio", if salvar { "Proteção configurada" } else { "Proteção removida" });
        self.pedir(Efeito::Publicar);
        Ok(self.estado_do_bloqueio())
    }

    /// Trava depois do tempo sem ninguém mexer no computador. Chamado por [`Nucleo::bater`].
    pub(crate) fn conferir_ociosidade(&mut self) {
        if !self.bloqueado() && self.bloqueio.idle(self.mundo.ocioso()) {
            self.travou();
        }
    }

    /// `enterLock`. Primeiro some com as contas; o resto vem depois.
    fn travou(&mut self) {
        self.anotar_bloqueio();
        self.mudou_a_tela();
        self.pedir(Efeito::FocarTela(Tela::Bloqueio));
        self.fechar_relatorio();
        self.pedir(Efeito::LimparSenhas);
        self.esquecer_exportacao();
        self.pedir(Efeito::FecharDialogos);
        self.pedir(Efeito::RecolherNotificacoes);
        for i in (0..CONTAS).filter(|&i| self.conta_aberta(i)).collect::<Vec<_>>() {
            self.pedir(Efeito::Som { conta: i, mudo: true });
        }
        self.interromper_regras();
        self.parar_envios();
    }
}
