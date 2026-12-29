//! Senha do app (`src/password-lock.js` e a parte do bloqueio de `src/main.js`). A política é de `preferencias::bloqueio`;
//! aqui ficam o arquivo, o sorteio e o que muda no app travado: só a tela de desbloqueio aparece, só ela é atendida, e
//! nada com nome ou número das contas sai em aviso, título ou celular. As contas continuam jogando, sem som.
//! A senha chega no pedido e morre nele: nunca vai para registro, erro, efeito ou estado.
use crate::celular::RespostaLeitura;
use crate::disco::{codigo, Disco};
use crate::js::{para_js, sim};
use crate::nucleo::{Efeito, Nucleo, CONTAS};
use crate::telas::Tela;
use crate::trava::Trava;
use preferencias::bloqueio::{Bloqueio, Cofre, Erro, Pedido};
use preferencias::gravacao::{DiscoGravacao, ErroDisco};
use preferencias::senha;
use regras::command_guard;
use remoto::cripto::sortear;
use serde_json::{json, Value};
use std::path::Path;
use std::sync::Arc;

pub const ARQUIVO: &str = "password-lock.json";
pub(crate) const BLOQUEADO: &str = "Aplicativo bloqueado.";
/// Sem conferir por mais que isto, o app esteve parado. A conferência é de segundo em segundo.
const LACUNA_MS: f64 = 10_000.0;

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
        self.trava.destravar();
        self.mostrar_depois = false;
        self.ultimo_uso = self.mundo.mono(); // A pessoa acabou de digitar.
        self.mudou_a_tela();
        self.escondido = false;
        self.pedir(Efeito::Esconder(false));
        self.pedir(Efeito::FocarTela(Tela::Principal));
        for i in (0..CONTAS).filter(|&i| self.conta_aberta(i)).collect::<Vec<_>>() {
            self.pedir(Efeito::Som { conta: i, mudo: sim(&self.config["muted"][i]) });
        }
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

    /// Trava depois do tempo sem ninguém mexer no computador. Chamado por [`Nucleo::bater`], e pela janela antes de atender
    /// cada pedido: ao acordar o computador, o primeiro pedido já encontra o app travado.
    ///
    /// O Windows só conta o último toque. Se o app ficou sem conferir (computador dormindo), o toque que o acordou apagaria o
    /// tempo dormido; por isso, depois de uma lacuna, vale o toque conhecido antes dela. O relógio (`Mundo::mono`) conta o
    /// tempo dormido. Sem resposta do Windows também vale o último toque conhecido.
    pub fn conferir_ociosidade(&mut self) {
        let agora = self.mundo.mono();
        let ultimo = self.mundo.ocioso().map_or(self.ultimo_uso, |s| agora - s * 1000.0);
        let lacuna = agora - std::mem::replace(&mut self.conferido, agora) > LACUNA_MS;
        let desde = if lacuna { ultimo.min(self.ultimo_uso) } else { ultimo };
        self.ultimo_uso = ultimo;
        if !self.bloqueado() && self.bloqueio.idle((agora - desde) / 1000.0) {
            self.travou();
        }
    }

    /// `enterLock`. A trava das outras threads fecha aqui mesmo. A ordem dos efeitos é a de [`Nucleo::tomar_efeitos`]: os
    /// envios ao celular param, as contas somem, e só depois vem o que pode demorar.
    fn travou(&mut self) {
        self.trava.travar();
        self.anotar_bloqueio();
        self.parar_envios();
        // O que nem chegou a sair do núcleo não sai mais. Os pedidos com uma tela esperando são recusados logo abaixo; salvar
        // e abrir no navegador, por quem os executa.
        for e in std::mem::take(&mut self.efeitos) {
            match e {
                Efeito::Enviar(d) => self.envio_respondido(d.ficha, RespostaLeitura::Abortado),
                // Com as contas ainda à vista, mostrar a janela seria mostrá-las.
                Efeito::MostrarJanela => self.mostrar_depois = true,
                Efeito::CopiarTexto { .. } | Efeito::AbrirRelatorio | Efeito::AbrirPasta(_) | Efeito::FocarConta(_) | Efeito::FocarTela(_) | Efeito::Reiniciar => {}
                // Nada das lives lê depois daqui; as janelas delas fecham logo abaixo.
                Efeito::AbrirLive { .. } | Efeito::LerLive { .. } | Efeito::SaldoLive { .. } | Efeito::RecarregarLive(_) => {}
                Efeito::PrepararExtensao { qual, .. } => self.extensoes.desistir(qual),
                outro => self.efeitos.push(outro),
            }
        }
        self.recusar_esperas();
        self.parar_lives(); // Como o enterLock do app atual: nenhuma live ou janela de entrada sobrevive ao bloqueio.
        self.escondido = false;
        self.nao_escondeu = false;
        self.pedir(Efeito::Esconder(true));
        self.mudou_a_tela();
        self.pedir(Efeito::FocarTela(Tela::Bloqueio));
        self.fechar_relatorio();
        self.pedir(Efeito::LimparSenhas);
        self.esquecer_exportacao();
        self.esquecer_backup();
        self.pedir(Efeito::FecharDialogos);
        self.pedir(Efeito::RecolherNotificacoes);
        for i in (0..CONTAS).filter(|&i| self.conta_aberta(i)).collect::<Vec<_>>() {
            self.pedir(Efeito::Som { conta: i, mudo: true });
        }
        self.interromper_regras();
    }

    /// Resposta de [`Efeito::Esconder`]. Uma falha não desfaz o bloqueio, e também não conta como feito: a janela é
    /// minimizada, o título avisa e o pedido se repete em [`Nucleo::bater`] até dar certo.
    pub fn escondeu(&mut self, esconder: bool, r: Result<(), String>) {
        if esconder != self.bloqueado() {
            return; // Resposta de antes de travar ou destravar.
        }
        self.escondido = r.is_ok();
        let Err(e) = r else {
            if esconder && std::mem::take(&mut self.mostrar_depois) {
                self.pedir_janela();
            }
            return;
        };
        if !std::mem::replace(&mut self.nao_escondeu, true) {
            let o_que = if esconder { "esconder as contas ao bloquear" } else { "mostrar as contas ao desbloquear" };
            self.anotar("erro", "bloqueio", &format!("Não foi possível {o_que} ({e}). Tentando de novo."));
            if esconder {
                self.pedir(Efeito::Minimizar);
            }
        }
    }

    /// A falha acima pediu para minimizar? Quem executa os efeitos faz isso na hora, antes do resto da lista: organizar e tirar
    /// o som podem demorar, e as contas ainda estão na tela.
    pub fn tomar_minimizar(&mut self) -> bool {
        let antes = self.efeitos.len();
        self.efeitos.retain(|e| *e != Efeito::Minimizar);
        self.efeitos.len() != antes
    }

    /// Alguém quer ver a janela, por fora das telas: bandeja, segunda abertura do programa, clique num aviso, ou o ícone da
    /// bandeja que não pôde ser criado. Travado, ela só aparece depois de confirmado que as contas estão escondidas, e só
    /// com a tela da senha.
    pub fn pedir_janela(&mut self) {
        if !self.pode_mostrar() {
            self.mostrar_depois = true;
            return self.repetir_esconder();
        }
        self.pedir(Efeito::MostrarJanela);
        if self.bloqueado() {
            self.pedir(Efeito::FocarTela(Tela::Bloqueio));
        }
    }

    /// Mostrar a janela agora não mostra nenhuma conta com o app travado.
    pub fn pode_mostrar(&self) -> bool {
        !self.bloqueado() || self.escondido
    }

    pub(crate) fn repetir_esconder(&mut self) {
        if !self.escondido {
            self.pedir(Efeito::Esconder(self.bloqueado()));
        }
    }

    /// Travado e confirmado: as contas estão escondidas, e nenhuma janela do Windows de antes continua aberta.
    pub fn bloqueio_completo(&self) -> bool {
        self.bloqueado() && self.escondido && self.trava.caixas_antigas().is_empty()
    }

    /// A resposta de `password-now`, depois dos efeitos: só é um sucesso se as contas sumiram mesmo.
    pub fn resposta_do_bloqueio(&self, r: Result<Value, String>) -> Result<Value, String> {
        if self.bloqueado() && !self.bloqueio_completo() {
            return Err("O app foi bloqueado, mas não confirmou que escondeu as contas. Feche a janela do app.".into());
        }
        r
    }

    /// Fechando agora, o app só abre de novo com a senha?
    pub fn protegido(&self) -> bool {
        self.bloqueio.state().0
    }

    /// Para as threads que agem fora da fila do app.
    pub fn trava(&self) -> &Arc<Trava> {
        &self.trava
    }
}
