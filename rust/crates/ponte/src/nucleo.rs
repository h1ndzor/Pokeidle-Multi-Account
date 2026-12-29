//! Estado do app e atendimento dos pedidos das telas (`ipcMain.handle('command')` de `src/main.js`).
//! O que mexe em janela ou página sai como [`Efeito`], para `rust/app` executar na ordem.
use crate::avisador::{AcaoNotificacao, Avisador, Notificacao, SEM_REDE};
use crate::avisos::{venceu, Avisos};
use crate::celular::{Celular, Despacho};
use crate::bloqueio::{self, CofreDoApp, BLOQUEADO};
use crate::catalogo::{self, NAO_DISPONIVEL};
use crate::config;
use crate::disco::Disco;
use crate::extensoes::{self, ContarNomes, Extensoes, Qual};
use crate::guardados::Guardados;
use crate::js::{conta, numero, sim};
use crate::leitura::{self, Leitura, Lida};
use crate::lives_app::{carregar, AjustesLives, ModoTroca, Proposta};
use lives::lives_memory::{AmbienteMemoria, Lancou, Metrica};
use lives::lives_recompensas::Acao;
use lives::lives_runner::{Abertura, Ambiente, Ficha, Janela, LivesRunner, INTERVALO_MS};
use lives::lives_troca::{self, Seguindo, TROCA_MS};
pub use lives::lives_runner::Fechamento;
use crate::memoria;
use crate::navegacao;
use crate::preferencias_app::Preferencias;
use crate::problema;
use crate::processo::{self, Queda};
use crate::relatorio::{self, Lugar};
use crate::telas::Tela;
use crate::trava::Trava;
use crate::uso::{Medidor, Processos};
pub use dados::history_command::{Dialogo, Escolha};
use preferencias::backup::RESTAURAVEIS;
use preferencias::backup_session::{backup_file_name, Ambiente as AmbienteDoBackup, Sessao, TTL_MS};
use preferencias::bloqueio::Bloqueio;
use preferencias::gravacao::temporary_path;
use registro::app_log::{local_stamp, Opcoes, Registro};
use registro::js::{comprimento, trim, Js};
use regras::account_health::Saude;
use regras::{command_guard, lives_policy, objectives, url_policy};
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet, HashMap, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use updates::release_notes::{self, Linha};
use util::{appearance, hidden_economy, performance_profiles, ui_layout};

pub const CONTAS: usize = 4;

/// O texto das novidades vai dentro do programa: não depende de um arquivo ao lado do .exe.
pub const NOVIDADES: &str = include_str!("../../../app/NOVIDADES.md");
/// De quanto em quanto tempo pedir de novo ao Windows que solte o impedimento de suspensão.
const REPETIR_ENERGIA_MS: f64 = 5_000.0;
const LINHAS_DO_REGISTRO: f64 = 150.0;
const INVALIDO: &str = "Comando inválido";
const CARREGANDO: &str = "Carregando…";
const GRAVAR_MS: f64 = 5_000.0;
/// A queda de um processo auxiliar chega a todas as páginas: o registro recebe uma linha só.
const AUXILIAR_REPETIDO_MS: f64 = 5_000.0;
/// Espera depois do último movimento do relatório para gravar o lugar dele.
const GRAVAR_RELATORIO_MS: f64 = 1_000.0;
const MEDIR_MS: f64 = 3_000.0;
/// A memória "de base" da conta é a de 5 min depois de a página abrir.
const BASE_DE_MEMORIA_MS: f64 = 300_000.0;
const SEM_RESPONDER: &str = "Página sem responder";

/// O que a janela deve fazer depois de um pedido ou aviso.
#[derive(Debug, Clone, PartialEq)]
pub enum Efeito {
    /// Recolocar as webviews conforme [`crate::desenho`].
    Organizar,
    /// Mandar o estado novo para as telas.
    Publicar,
    /// Abrir o endereço inicial do jogo na conta.
    Abrir(usize),
    /// Fechar o jogo da conta (página vazia).
    Fechar(usize),
    Recarregar { conta: usize, sem_cache: bool },
    Som { conta: usize, mudo: bool },
    Zoom { conta: usize, fator: f64 },
    /// Ler a página da conta com [`leitura::CONSULTA`] e devolver o resultado com a mesma ficha.
    Consultar { conta: usize, ficha: u64 },
    FocarConta(usize),
    FocarTela(Tela),
    /// Trazer a janela para a frente.
    MostrarJanela,
    AbrirPasta(PathBuf),
    /// Abrir este endereço do jogo no navegador padrão do computador. A tela só recebe a resposta depois disso.
    AbrirNavegador(String),
    /// Criar a janela do relatório em [`Nucleo::lugar_do_relatorio`].
    AbrirRelatorio,
    FecharRelatorio,
    /// Ler os contadores do Windows e chamar [`Nucleo::medida`].
    Medir,
    /// Mandar a medida nova para o rodapé e o relatório. As outras telas a recebem no próximo [`Efeito::Publicar`].
    PublicarMedida,
    /// Mostrar uma notificação do Windows e chamar [`Nucleo::notificacao_mostrada`].
    Notificar(Notificacao),
    /// Mandar este pedido pela internet e chamar [`Nucleo::envio_respondido`], sempre. Prazo: [`crate::celular::TIMEOUT_MS`].
    Enviar(Despacho),
    /// Desistir destes envios. Cada um ainda responde, como abortado.
    CancelarEnvios(Vec<u64>),
    /// Copiar este texto (relatório de problema) e chamar [`Nucleo::texto_copiado`]. A tela só recebe a resposta depois disso.
    /// Outro programa pode estar com a área presa: depois da espera, só copiar se `geracao` ainda valer ([`Trava::vale`]).
    CopiarTexto { espera: u64, texto: String, geracao: u64 },
    /// Responder à tela o pedido que ficou esperando (ver [`Nucleo::tomar_espera`]).
    Responder { espera: u64, resposta: Result<Value, String> },
    /// Abrir a janela de salvar e chamar [`Nucleo::exportar`] com o mesmo número. A tela só recebe a resposta depois disso.
    EscolherArquivo { operacao: u64, dialogo: Dialogo },
    /// Abrir a janela de salvar (exportar) ou de abrir (conferir) do backup e chamar [`Nucleo::backup_escolheu`].
    EscolherArquivoBackup { operacao: u64, abrir: bool, dialogo: Dialogo },
    /// Reiniciar o app para valer o backup aplicado (`app.relaunch()` do app atual).
    Reiniciar,
    /// Impedir a suspensão do sistema (`powerSaveBlocker` de `prevent-app-suspension` no app atual).
    ManterAcordado(bool),
    /// Criar ou tirar o ícone da bandeja (`trayControl.sync` no app atual).
    Bandeja(bool),
    /// `true`: esconder e desligar todas as páginas, fora a da senha, e o relatório; `false`: trazê-las de volta. Conferir no
    /// Windows e chamar [`Nucleo::escondeu`]. As contas continuam jogando.
    Esconder(bool),
    /// Não deu para esconder as contas: tirar a janela inteira da tela.
    Minimizar,
    /// O app travou: apagar o que estava digitado nos campos de senha das telas.
    LimparSenhas,
    /// O app travou: fechar as janelas do Windows que ele abriu (salvar, mensagens), como quem desiste.
    FecharDialogos,
    /// O app travou: tirar as notificações dele da tela e da central do Windows.
    RecolherNotificacoes,
    /// Criar a janela de uma live oficial (ou de entrada) escondida e muda, com o destino já validado,
    /// e avisar por lives_fechou se não abrir. A janela da live tem o número da ficha.
    AbrirLive { ficha: Ficha, alvo: Value, url: String, entrada: bool, quality160: bool, opcoes: Option<Value> },
    /// Destruir a janela da live. A que o Windows não destrói some da tela, e o app insiste.
    FecharLive(Janela),
    /// Opções novas para uma janela de live já aberta (poupar dados, esconder o chat).
    OpcoesLive { janela: Janela, config: Value },
    /// Ler o estado do player na página da live e chamar lives_leu com a resposta (None: não respondeu).
    LerLive { janela: Janela, pedido: u64 },
    /// Ler o botão Seguir e a lista lateral da página da live e chamar lives_seguiu. Só lê; sem resposta, desconhecido.
    SeguirLive { janela: Janela, pedido: u64 },
    /// Ler o saldo, sem clicar, e chamar lives_premiou com a resposta. Passado `ate` (ms desde 1970), a página não lê mais.
    SaldoLive { janela: Janela, pedido: u64, ate: f64 },
    /// Recarregar a página da live, a pedido do vigia de memória. A janela segue aberta.
    RecarregarLive(Janela),
    /// Perguntar na janela do Windows se sai da Twitch e da Kick; a resposta volta em confirmou_saida_lives.
    /// A tela que pediu só recebe a resposta depois disso.
    PerguntarSaidaLives { espera: u64 },
    /// Fora da fila do app: escolher a pasta (com `escolher`), rodar [`extensoes::preparar`] e chamar
    /// [`Nucleo::extensao_preparada`], sempre.
    PrepararExtensao { operacao: u64, qual: Qual, escolher: bool },
    /// Deixar ligadas no perfil da conta SÓ as extensões destas pastas e chamar [`Nucleo::extensoes_acertadas`], antes do efeito
    /// seguinte. Só existe para as contas do jogo, e só com [`Nucleo::extensoes_ligadas`].
    AcertarExtensoes { conta: usize, pastas: Vec<(Qual, String)>, recarregar: bool },
    /// As contas soltaram a versão antiga: chamar [`Nucleo::trocar_extensao`].
    TrocarExtensao(Qual),
    /// Depois da troca, com as contas já carregadas: chamar [`Nucleo::concluir_extensao`], que responde à tela.
    ConcluirExtensao(Qual),
    /// As contas a soltaram: chamar [`Nucleo::apagar_extensao`].
    ApagarExtensao(Qual),
    /// Apagar os dados de login das Lives (perfil separado do das contas) e chamar lives_limpo: com sucesso, só depois de o
    /// Windows confirmar que nenhuma janela delas existe e que os dados saíram.
    LimparLives,
}

/// Relógio e sorteio, para os testes poderem fixá-los.
pub trait Mundo: Send {
    /// Milissegundos desde 1970.
    fn agora(&self) -> f64;
    /// Milissegundos de um relógio que nunca volta nem salta (`performance.now()`), e que conta o tempo com o computador dormindo.
    fn mono(&self) -> f64;
    /// Minutos a leste de UTC (Brasília: -180).
    fn fuso(&self) -> i32;
    /// `n` bytes sorteados, em hexadecimal.
    fn sorteio(&mut self, n: usize) -> String;
    /// `false` só quando o Windows tem certeza de que não há rede.
    fn online(&self) -> bool {
        true
    }
    /// Segundos desde a última vez que alguém mexeu no mouse ou no teclado do computador. None: o Windows não disse.
    fn ocioso(&self) -> Option<f64> {
        Some(0.0)
    }
    /// Cifra de um jeito que só este usuário deste computador abre. None: não deu, e nada pode ser guardado.
    fn cifrar(&self, _claro: &str) -> Option<Vec<u8>> {
        None
    }
    fn decifrar(&self, _cifrado: &[u8]) -> Option<String> {
        None
    }
    /// O início com o Windows existe neste programa? (Só no app instalado, não na conferência automática.)
    /// Quantos nomes um arquivo tem no disco. O programa pergunta ao Windows.
    fn contar_nomes(&self) -> ContarNomes {
        extensoes::nomes_do_arquivo
    }
    /// O navegador das contas aceita extensões mesmo sem a /hunt importada e conferida ao abrir? NÃO no programa: lá ele só
    /// aceita quando a pessoa já importou a /hunt (ver [`extensoes`]). Só os testes e a primeira fase da conferência
    /// automática, com páginas sintéticas, respondem que sim, para provar o caminho inteiro numa abertura só.
    fn extensoes_desde_o_inicio(&self) -> bool {
        false
    }
    fn inicio_windows_suportado(&self) -> bool {
        false
    }
    /// Registra ou tira o programa do início do Windows. O app real usa o registro do usuário; os testes guardam o pedido.
    fn definir_inicio_com_windows(&self, _ligado: bool) -> Result<(), String> {
        Err("início com o Windows indisponível".into())
    }
    /// Pasta de Downloads do Windows, para o diálogo de salvar o backup. None: o diálogo recebe só o nome do arquivo.
    fn pasta_downloads(&self) -> Option<String> {
        None
    }
    /// As alavancas de memória (`memoria`) valem? No app, sim, a menos que `POKEIDLE_RAM=padrao`. Nos testes, não: assim os
    /// testes antigos continuam vendo as opções das lives como a pessoa escolheu.
    fn economia_de_ram(&self) -> bool {
        false
    }
}

#[derive(Default)]
struct AmbienteBackup {
    agora: f64,
    sorteios: VecDeque<String>,
    logs: Vec<(bool, String)>,
}

impl AmbienteDoBackup for AmbienteBackup {
    fn agora(&mut self) -> f64 {
        self.agora
    }
    fn temporario(&mut self, destino: &str) -> String {
        let sorteio = self.sorteios.pop_front().unwrap_or_else(|| "0".repeat(12));
        temporary_path(destino, std::process::id(), &sorteio)
    }
    fn info(&mut self, mensagem: &str) {
        self.logs.push((false, mensagem.to_string()));
    }
    fn error(&mut self, mensagem: &str) {
        self.logs.push((true, mensagem.to_string()));
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum EsperaBackup {
    Exportar,
    Previa,
}

#[derive(Default)]
pub struct Conta {
    /// O jogo está aberto nesta conta.
    pub aberta: bool,
    pub situacao: String,
    /// Site bloqueado: passa na frente da situação por um tempo.
    pub aviso: String,
    aviso_desde: f64,
    /// As travas não ligaram e o jogo não foi aberto.
    sem_protecao: bool,
    pub saude: Saude,
    /// O que se sabe do jogo. Some quando a conta é desligada.
    pub(crate) leitura: Leitura,
    /// Muda a cada vez que a conta é ligada: o histórico não soma uma sessão com a outra.
    pub(crate) abertura: u64,
    /// A última navegação não deu certo ou a página caiu: o que está na tela é uma página de erro, que também responde à
    /// consulta. Vale até uma página boa abrir.
    pagina_ruim: bool,
    /// O navegador avisou que a página não responde, e nada veio dela desde então. Sai quando ela responde a uma consulta
    /// ou quando outra página abre. A resposta que o app dá por ela no login não conta.
    travada: bool,
    /// Memória da página na última medida e a "de base", em MB.
    pub(crate) memoria: Option<f64>,
    pub(crate) memoria_base: Option<f64>,
    /// Quando a página terminou de abrir, no relógio que não volta.
    aberta_em: Option<f64>,
}

/// Processo auxiliar que caiu: conta (só se é de uma só), tipo, motivo e código.
type Auxiliar = (Option<usize>, i32, Option<i32>, Option<i32>);

/// Pedido de seção para a tela: ela só abre a seção quando o número cresce.
pub struct PedidoDeSecao {
    pub secao: String,
    pub serie: u64,
}

pub struct Nucleo {
    pub(crate) config: Value,
    pub(crate) contas: [Conta; CONTAS],
    pub(crate) selecionada: Option<usize>,
    pub(crate) ultima: usize,
    pub(crate) pagina: &'static str,
    pub(crate) menu: Option<usize>,
    pub(crate) assistente: bool,
    pub(crate) paleta: bool,
    pub(crate) barra_oculta: bool,
    pub(crate) pedido_secao: Option<PedidoDeSecao>,
    pub(crate) atividade: u64,
    pub(crate) motor: String,
    pub(crate) tamanho: (f64, f64),
    pub(crate) mundo: Box<dyn Mundo>,
    /// A leitura das mensagens do jogo está ligada na página da conta.
    pub(crate) vigiando: [bool; CONTAS],
    /// Últimos avisos, do mais novo para o mais velho.
    pub(crate) recentes: VecDeque<Value>,
    ultima_consulta: Option<f64>,
    fichas: u64,
    /// Histórico por dia e contadores de raros.
    pub(crate) guardados: Guardados,
    ultima_gravacao: f64,
    gravacao_falhou: bool,
    /// Página ou conexão caída: motivo e desde quando. O cartão com "Recarregar" fica no lugar do jogo.
    pub(crate) caidas: [Option<(String, f64)>; CONTAS],
    /// A pessoa pode estar vendo a janela (não está minimizada).
    visivel: bool,
    /// Último processo auxiliar anotado, e quando.
    ultimo_auxiliar: Option<(Auxiliar, f64)>,
    /// O relatório flutuante, enquanto está aberto.
    pub(crate) relatorio: Option<relatorio::Aberto>,
    /// Uso de CPU e memória; nulo sem medida.
    pub(crate) uso: Value,
    medidor: Medidor,
    pedi_medida: Option<f64>,
    medida_falhou: bool,
    /// A janela de salvar está aberta: o número da operação e se o modo privado valia ao abri-la.
    exportando: Option<(u64, bool)>,
    /// Sessão do backup: prévia validada, cópia antes de aplicar e `pin` para as gravações seguintes.
    backup: Sessao<Disco, AmbienteBackup>,
    /// Operação de backup esperando a janela do Windows.
    backup_espera: Option<(u64, EsperaBackup)>,
    /// O reinício para valer o backup já foi pedido.
    reiniciando_para_backup: bool,
    preferencias: Preferencias,
    registro: Registro<Disco>,
    pub(crate) avisos: Avisos,
    pub(crate) extensoes: Extensoes,
    pub(crate) avisador: Avisador,
    pub(crate) celular: Celular,
    /// Retrato das preferências antes de um perfil aplicado (`profileUndo`).
    pub(crate) perfil_desfazer: Option<Value>,
    /// Versão deste programa.
    pub(crate) versao: String,
    /// Novidades desta versão que a pessoa ainda não dispensou.
    pub(crate) novidades: Vec<Linha>,
    /// RAM total que o Windows informou, em bytes.
    ram_total: Option<f64>,
    /// A última medida por grupo (`memoria`) e quando chegou, no relógio que não volta. Fica só na memória do programa.
    amostra_de_memoria: Option<(f64, memoria::Amostra)>,
    /// A espera da última cópia do relatório de memória, para o registro dizer qual relatório não foi copiado.
    copia_de_memoria: Option<u64>,
    /// O que o Windows recusou desde o último pedido de uma tela, no texto que a pessoa vai ler.
    pub(crate) recusa_do_windows: Option<String>,
    pub(crate) bloqueio: Bloqueio<CofreDoApp>,
    pub(crate) trava: Arc<Trava>,
    /// O último toque conhecido no mouse ou no teclado, e quando isso foi conferido, no relógio que não volta.
    pub(crate) ultimo_uso: f64,
    pub(crate) conferido: f64,
    /// O último [`Efeito::Esconder`] foi feito e conferido.
    pub(crate) escondido: bool,
    /// Uma falha dele neste bloqueio já foi anotada.
    pub(crate) nao_escondeu: bool,
    pub(crate) efeitos: Vec<Efeito>,
    /// Alguém pediu a janela com o app travado e as contas ainda à vista: ela aparece quando a janela confirmar que as escondeu.
    pub(crate) mostrar_depois: bool,
    /// O Windows recusou soltar o impedimento de suspensão: quando pedir de novo.
    energia_presa: Option<f64>,
    /// As janelas escondidas das lives oficiais (etapa 6). O saldo delas vem desligado; nada aqui clica na página.
    pub(crate) lives: LivesRunner,
    /// Favoritos, leitura do botão Seguir, ordem, alvo das janelas e modo de troca.
    pub(crate) lives_ajustes: AjustesLives,
    /// Janelas de live que o app confirmou prontas (página aberta e qualidade aplicada).
    lives_prontas: Vec<Janela>,
    /// Processo de renderização de cada janela de live, da última medida.
    lives_pids: HashMap<Janela, u32>,
    /// Memória privada de cada processo do navegador, em MB, da última medida.
    lives_metricas: Vec<(u32, Option<f64>)>,
    /// RAM livre que o Windows informou na última medida.
    lives_livre: Option<f64>,
    /// O relógio das lives está ligado; a batida do app é quem dispara o tick.
    lives_relogio: bool,
    lives_ultimo_tick: Option<f64>,
    lives_pedi_medida: Option<f64>,
    /// A tela que pediu sair das plataformas espera a resposta da janela do Windows.
    lives_saida_espera: Option<u64>,
}

/// Retrato do que um perfil muda neste app: só o que age de verdade (modo leve, economia, impedir suspensão e o
/// nome do perfil). A recarga por memória não entra: ela não existe em Rust.
fn retrato_de_perfis(c: &Value) -> Value {
    json!({
        "lightMode": c["lightMode"].clone(), "economy": c["economy"].clone(), "keepAwake": c["keepAwake"].clone(),
        "performanceProfile": c["performanceProfile"].clone(),
    })
}

/// Devolve ao config o retrato de `retrato_de_perfis`.
fn restaurar_perfis(c: &mut Value, retrato: &Value) {
    for campo in ["lightMode", "economy", "keepAwake", "performanceProfile"] {
        c[campo] = retrato[campo].clone();
    }
}

/// Seção pedida → página (`src/pages.js`).
fn pagina_da_secao(secao: &str) -> &'static str {
    match secao {
        "summary" => "painel",
        "objectives" => "objetivos",
        "activity" => "atividade",
        "twitch" | "kick" | "lives" | "lives-app" => "farming",
        "dailies" => "automacao",
        _ => "ajustes",
    }
}

fn invalido<T>(texto: &str) -> Result<T, String> {
    Err(texto.into())
}

impl Nucleo {
    /// Abre as preferências e o registro da `pasta` desta versão. Nunca é a pasta do app atual.
    pub fn abrir(pasta: &Path, versao: &str, mundo: Box<dyn Mundo>) -> Nucleo {
        Self::abrir_com_novidades(pasta, versao, "", mundo)
    }

    /// Como [`Nucleo::abrir`], com o texto das novidades ([`NOVIDADES`] no programa).
    pub fn abrir_com_novidades(pasta: &Path, versao: &str, novidades: &str, mundo: Box<dyn Mundo>) -> Nucleo {
        let (agora, mono) = (mundo.agora(), mundo.mono());
        let carimbo = local_stamp(agora, mundo.fuso());
        let registro = Registro::abrir(pasta.join("logs"), Disco, Opcoes::default());
        let aberta = Preferencias::abrir(pasta, &carimbo, agora);
        let (ajustes_lives, aviso_lives) = carregar(pasta);
        let (extensoes, recusadas) = Extensoes::abrir(pasta, mundo.contar_nomes(), mundo.extensoes_desde_o_inicio());
        let arquivo_backup = aberta.preferencias.caminho().to_string_lossy().into_owned();
        let mut n = Nucleo {
            assistente: !sim(&aberta.config["setupDone"]),
            config: aberta.config,
            contas: Default::default(),
            selecionada: None,
            ultima: 0,
            pagina: "contas",
            menu: None,
            paleta: false,
            barra_oculta: false,
            pedido_secao: None,
            atividade: 0,
            motor: String::new(),
            tamanho: (0.0, 0.0),
            mundo,
            vigiando: [false; CONTAS],
            recentes: VecDeque::new(),
            ultima_consulta: None,
            fichas: 0,
            guardados: Guardados::abrir(pasta),
            ultima_gravacao: 0.0,
            gravacao_falhou: false,
            caidas: Default::default(),
            ultimo_auxiliar: None,
            visivel: true,
            relatorio: None,
            uso: Value::Null,
            medidor: Medidor::default(),
            pedi_medida: None,
            medida_falhou: false,
            exportando: None,
            backup: Sessao::new(&arquivo_backup, Disco, AmbienteBackup::default(), versao, TTL_MS, &RESTAURAVEIS),
            backup_espera: None,
            reiniciando_para_backup: false,
            preferencias: aberta.preferencias,
            registro,
            avisos: Avisos::default(),
            extensoes,
            avisador: Avisador::novo(agora),
            celular: Celular::novo(),
            bloqueio: bloqueio::abrir(pasta),
            trava: Arc::default(),
            ultimo_uso: mono,
            conferido: mono,
            escondido: true,
            nao_escondeu: false,
            efeitos: Vec::new(),
            perfil_desfazer: None,
            versao: versao.into(),
            novidades: Vec::new(),
            ram_total: None,
            amostra_de_memoria: None,
            copia_de_memoria: None,
            recusa_do_windows: None,
            mostrar_depois: false,
            energia_presa: None,
            lives: LivesRunner::novo(),
            lives_ajustes: ajustes_lives,
            lives_prontas: Vec::new(),
            lives_pids: HashMap::new(),
            lives_metricas: Vec::new(),
            lives_livre: None,
            lives_relogio: false,
            lives_ultimo_tick: None,
            lives_pedi_medida: None,
            lives_saida_espera: None,
        };
        if n.bloqueado() {
            // Um aviso da vez anterior pode estar na central do Windows.
            n.trava.travar();
            n.escondido = false;
            n.pedir(Efeito::RecolherNotificacoes);
            n.pedir(Efeito::Esconder(true));
        }
        n.anotar("info", "app", &format!("Início do PokeIdle Multi em Rust {versao}"));
        if let Some(aviso) = aberta.aviso {
            n.anotar("erro", "preferencias", &aviso);
        }
        if let Some(aviso) = aviso_lives {
            n.anotar("aviso", "lives", &aviso);
        }
        n.anotar_bloqueio();
        n.avisar_extensoes(recusadas);
        n.preparar_celular();
        for i in 0..CONTAS {
            let ligada = sim(&n.config["enabled"][i]);
            n.contas[i].aberta = ligada;
            n.contas[i].situacao = if ligada { CARREGANDO } else { "Desativada" }.into();
        }
        n.sincronizar_inicio_com_windows();
        if sim(&n.config["keepAwake"]) {
            n.pedir(Efeito::ManterAcordado(true));
        }
        if sim(&n.config["trayMode"]) {
            n.pedir(Efeito::Bandeja(true));
        }
        // Diferente do app atual, só dispensar marca a versão como vista: quem abre pela primeira vez, ou vem de uma versão
        // sem novidades, também as vê, e uma versão sem texto não é marcada.
        if n.config["seenVersion"] != versao {
            n.novidades = release_notes::linhas_para(&updates::js::Js::Str(novidades.into()), &updates::js::Js::Str(versao.into()));
        }
        n
    }

    /// `autostart.apply(config.startWithWindows)` na abertura. Falha vai para o registro, sem impedir o app.
    fn sincronizar_inicio_com_windows(&mut self) {
        // Preferências ilegíveis (arquivo que não leu ou não é JSON) não são decisão da pessoa: não tocar no registro.
        if self.preferencias.suspensas() {
            return;
        }
        if !self.mundo.inicio_windows_suportado() {
            return;
        }
        let ligado = sim(&self.config["startWithWindows"]);
        if let Err(e) = self.mundo.definir_inicio_com_windows(ligado) {
            self.anotar("aviso", "windows", &format!("Falha ao sincronizar início com o Windows: {e}"));
        }
    }

    fn tentar_restaurar_inicio(&mut self, anterior: bool) {
        if let Err(e) = self.mundo.definir_inicio_com_windows(anterior) {
            self.anotar("aviso", "windows", &format!("Falha ao restaurar início com o Windows: {e}"));
        }
    }

    /// A RAM total que o Windows informou, em bytes, para o relatório de problema.
    /// Guarda a medida por grupo para o relatório de memória. Chega junto com a de CPU e memória, também com o rodapé escondido.
    pub fn amostra_de_memoria(&mut self, a: memoria::Amostra) {
        self.amostra_de_memoria = Some((self.mundo.mono(), a));
    }

    /// A última medida por grupo (`memoria::resumo_json`) e há quantos milissegundos chegou. Para a conferência da CI.
    pub fn memoria_por_grupo(&self) -> Option<(f64, Value)> {
        self.amostra_de_memoria.as_ref().map(|(quando, a)| (self.mundo.mono() - quando, memoria::resumo_json(a)))
    }

    /// O relatório de memória (`memoria::relatorio`): números, estados e frases fixas, sem nada que a pessoa escreveu.
    fn texto_da_memoria(&self) -> String {
        let alavancas = self.mundo.economia_de_ram();
        let cfg = self.lives.state();
        // Só a parte das opções que muda a janela; o resto da configuração não sai daqui.
        let ligadas = sim(&cfg["enabled"]).then(|| {
            let (q, o) = memoria::opcoes_das_lives(alavancas, sim(&cfg["quality160"]), Some(&cfg));
            let o = o.unwrap_or_default();
            (q, sim(&o["saveData"]), sim(&o["hideChat"]))
        });
        let situacao = memoria::Situacao {
            versao: self.versao.clone(),
            alavancas,
            idade: self.amostra_de_memoria.as_ref().map(|(quando, _)| (self.mundo.mono() - quando) / 1000.0),
            ram_total: self.ram_total,
            contas: self.contas.iter().take(self.quantas()).map(|c| c.aberta).collect(),
            opcoes_lives: ligadas,
        };
        memoria::relatorio(self.amostra_de_memoria.as_ref().map(|(_, a)| a), &situacao)
    }

    pub fn ram_total(&mut self, bytes: Option<f64>) {
        self.ram_total = bytes;
    }

    pub fn config(&self) -> &Value {
        &self.config
    }

    pub fn conta_aberta(&self, i: usize) -> bool {
        self.contas[i].aberta
    }

    /// Os efeitos pendentes, na ordem em que surgiram. Travado o app, primeiro os envios ao celular param, depois as contas
    /// somem e a tela da senha toma o lugar delas; o som fica por último, porque cada mudança pode esperar o navegador.
    pub fn tomar_efeitos(&mut self) -> Vec<Efeito> {
        if self.efeitos.contains(&Efeito::Publicar) {
            self.conferir_caidas();
        }
        let mut efeitos = std::mem::take(&mut self.efeitos);
        if self.bloqueado() {
            efeitos.sort_by_key(|e| match e {
                Efeito::CancelarEnvios(_) => 0,
                Efeito::Esconder(_) => 1,
                Efeito::Organizar => 2,
                Efeito::Som { .. } => 4,
                _ => 3,
            });
        }
        efeitos
    }

    /// `recoveryOf`: só falha de página ou de conexão confirmada. Login e avisos do jogo continuam na tela, para a pessoa agir.
    fn conferir_caidas(&mut self) {
        let agora = self.mundo.agora();
        let mut mudou = false;
        for i in 0..CONTAS {
            let c = &self.contas[i];
            let saude = c.saude.estado();
            let motivo = match c.leitura.problema() {
                _ if !c.aberta || i >= self.quantas() => None,
                _ if saude.problem => Some(saude.message.to_string()),
                Some(("offline" | "silent", texto)) => Some(texto.to_string()),
                _ => None,
            };
            let antes = self.caidas[i].take();
            mudou |= antes.is_some() != motivo.is_some();
            self.caidas[i] = motivo.map(|m| (m.chars().take(120).collect(), antes.map_or(agora, |(_, desde)| desde)));
        }
        if mudou {
            self.pedir(Efeito::Organizar);
            self.pedir(Efeito::Publicar);
        }
    }

    pub(crate) fn pedir(&mut self, e: Efeito) {
        // Organizar e publicar valem pelo estado final: um de cada basta, e por último.
        if matches!(e, Efeito::Organizar | Efeito::Publicar | Efeito::PublicarMedida) {
            self.efeitos.retain(|x| *x != e);
        } else if matches!(e, Efeito::Esconder(_)) {
            self.efeitos.retain(|x| !matches!(x, Efeito::Esconder(_)));
        }
        self.efeitos.push(e);
    }

    pub fn anotar(&mut self, nivel: &str, origem: &str, texto: &str) {
        let carimbo = local_stamp(self.mundo.agora(), self.mundo.fuso());
        let texto = Js::Str(texto.into());
        match nivel {
            "erro" => self.registro.error(Some(&carimbo), origem, &texto),
            "aviso" => self.registro.warn(Some(&carimbo), origem, &texto),
            _ => self.registro.info(Some(&carimbo), origem, &texto),
        }
    }

    /// Muda as preferências e grava; se a gravação falhar, volta ao que estava e devolve o erro.
    pub(crate) fn mudar(&mut self, f: impl FnOnce(&mut Value)) -> Result<(), String> {
        let antes = self.config.clone();
        f(&mut self.config);
        self.salvar().inspect_err(|_| self.config = antes)
    }

    /// Para o que o app anota sozinho (hora de um voto, de um envio): sem disco, vale até fechar, e não se repete a cada
    /// volta. A falha já vai para o registro.
    pub(crate) fn mudar_mesmo_sem_gravar(&mut self, f: impl FnOnce(&mut Value)) {
        f(&mut self.config);
        let _ = self.salvar();
    }

    fn salvar(&mut self) -> Result<(), String> {
        let sorteio = self.mundo.sorteio(6);
        // `preferenceText` do app atual: o que vai para o arquivo, com o `pin` do backup por cima.
        let base = config::preparar_para_gravacao(&self.config);
        let texto = self.backup.pin(&crate::js::para_js(&base)).stringify_indentado();
        let r = self.preferencias.salvar_texto(&texto, &sorteio);
        if let Err(e) = &r {
            self.anotar("erro", "preferencias", &e.clone());
        }
        r
    }

    /// As preferências não puderam ser lidas e nada está sendo gravado.
    pub fn preferencias_suspensas(&self) -> bool {
        self.preferencias.suspensas()
    }

    /// Só depois de a pessoa confirmar que quer começar com os padrões. `geracao`: a de [`crate::trava::Promessa`] da pergunta;
    /// uma resposta de antes do último bloqueio não vale.
    pub fn recriar_preferencias(&mut self, geracao: u64) -> Result<(), String> {
        if !self.trava.vale(geracao) {
            return invalido(BLOQUEADO);
        }
        let sorteio = self.mundo.sorteio(6);
        match self.preferencias.recriar(&sorteio) {
            Ok(config) => {
                self.config = config;
                // Agora sim há uma decisão válida (os padrões): o início com o Windows volta a ser sincronizado.
                self.sincronizar_inicio_com_windows();
                self.mudou_o_destino();
                self.anotar("info", "preferencias", "Preferências recriadas com os valores padrão; gravações liberadas.");
                self.pedir(Efeito::Organizar);
                self.pedir(Efeito::Publicar);
                Ok(())
            }
            Err(e) => {
                self.anotar("erro", "preferencias", &format!("Não foi possível recriar as preferências ({e}). Nada mudou."));
                Err(e)
            }
        }
    }

    // ---- avisos vindos da janela e das páginas ----

    pub fn motor_conhecido(&mut self, versao: &str) {
        self.motor = versao.into();
        self.pedir(Efeito::Publicar);
    }

    /// Área útil da janela, em pixels independentes da escala da tela.
    pub fn janela_medida(&mut self, largura: f64, altura: f64) {
        if self.tamanho != (largura, altura) {
            self.tamanho = (largura, altura);
            self.pedir(Efeito::Organizar);
            self.pedir(Efeito::Publicar);
        }
    }

    /// Tamanho e posição ao fechar, para reabrir igual. Falha aqui não impede o fechamento.
    pub fn guardar_janela(&mut self, limites: Option<[i64; 4]>, maximizada: bool) {
        let Some([x, y, l, a]) = limites else { return };
        let _ = self.mudar(|c| c["window"] = json!({ "bounds": { "x": x, "y": y, "width": l, "height": a }, "maximized": maximizada }));
    }

    pub fn encerrar(&mut self) {
        self.parar_lives();
        self.guardar_relatorio();
        self.gravar_guardados();
        self.anotar("info", "app", "Fim");
    }

    pub fn pagina_comecou(&mut self, i: usize) {
        if self.contas[i].aberta {
            self.contas[i].situacao = CARREGANDO.into();
            self.contas[i].leitura.pagina_nova();
            self.pedir(Efeito::Publicar);
        }
    }

    pub fn pagina_abriu(&mut self, i: usize, http: i32) {
        if !self.contas[i].aberta {
            return;
        }
        self.contas[i].pagina_ruim = http >= 400;
        self.contas[i].travada = false;
        if http >= 400 {
            self.contas[i].situacao = format!("Erro: o servidor respondeu {http}");
            return self.cuidar(i, |s, ctx| s.falha(ctx, &format!("Servidor respondeu HTTP {http}"), http >= 500, None));
        }
        self.contas[i].situacao = "Pronta".into();
        self.contas[i].aviso.clear();
        self.contas[i].memoria_base = None;
        self.contas[i].aberta_em = Some(self.mundo.mono());
        self.cuidar(i, |s, ctx| s.carregada(ctx));
        self.pedir(Efeito::Zoom { conta: i, fator: self.zoom_de(i) });
    }

    pub fn pagina_falhou(&mut self, i: usize, codigo: i32) {
        if self.contas[i].aberta {
            self.contas[i].pagina_ruim = true;
            self.contas[i].situacao = "A página não abriu. Use ↻ para tentar novamente.".into();
            self.cuidar(i, |s, ctx| s.falha(ctx, "A página não abriu", true, Some(&format!("código {codigo}"))));
        }
    }

    /// A página principal da conta parou. A leitura esquece a conexão e o estado de antes (M2 da pré-revisão de 25/12).
    pub fn pagina_caiu(&mut self, i: usize) {
        self.pagina_parou(i, None);
    }

    fn pagina_parou(&mut self, i: usize, detalhe: Option<&str>) {
        if self.contas[i].aberta {
            let agora = self.mundo.agora();
            self.contas[i].leitura.pagina_caiu(agora);
            self.contas[i].pagina_ruim = true;
            self.contas[i].situacao = "Página interrompida. Use ↻.".into();
            self.cuidar(i, |s, ctx| s.falha(ctx, "Página interrompida", true, detalhe));
        }
    }

    /// Aviso `ProcessFailed` do WebView2 na página da conta. Devolve a decisão, para a janela saber se a escuta da rede
    /// precisa ser pedida de novo quando a página voltar.
    pub fn processo_falhou(&mut self, i: usize, tipo: i32, motivo: Option<i32>, codigo: Option<i32>) -> Queda {
        let queda = processo::queda(tipo);
        let detalhe = processo::detalhe(tipo, motivo, codigo);
        match queda {
            Queda::Pagina => self.pagina_parou(i, Some(&detalhe)),
            // Como o `unresponsive` do app atual. Sai quando a página responder de novo.
            // Pergunta já: a resposta só vem quando ela destravar, e cancela a recarga marcada (15 s). Esperar a consulta
            // dos 20 s recarregaria um jogo que já voltou. O navegador repete o aviso; a pergunta pendente serve.
            Queda::SemResponder if self.contas[i].aberta => {
                self.contas[i].travada = true;
                self.cuidar(i, |s, ctx| s.falha(ctx, SEM_RESPONDER, true, None));
                self.consultar(i);
            }
            Queda::SemResponder => {}
            Queda::SoRegistro => {
                let conta = processo::e_de_uma_conta(tipo).then_some(i);
                let agora = self.mundo.mono();
                let chave = (conta, tipo, motivo, codigo);
                if self.ultimo_auxiliar.is_some_and(|(c, t)| c == chave && agora >= t && agora - t < AUXILIAR_REPETIDO_MS) {
                    return queda;
                }
                self.ultimo_auxiliar = Some((chave, agora));
                let nivel = if processo::grave(motivo) { "erro" } else { "aviso" };
                match conta {
                    Some(i) => self.anotar(nivel, "processo", &format!("Conta {:02}: quadro dentro do jogo encerrado ({detalhe})", i + 1)),
                    None => self.anotar(nivel, "processo", &format!("Processo auxiliar encerrado ({detalhe})")),
                }
            }
        }
        queda
    }

    /// Uma trava barrou um site. Só o nome dele chega aqui.
    pub fn site_bloqueado(&mut self, i: usize, site: &str) {
        let agora = self.mundo.agora();
        let c = &mut self.contas[i];
        c.aviso = format!("Site bloqueado nesta versão: {site}");
        c.aviso_desde = agora;
        // A página barrada não termina de carregar. Se foi só um pedaço dela, "Pronta" chega em seguida.
        if c.situacao == CARREGANDO {
            c.situacao = "A página parou num site bloqueado. Use ↻ para tentar de novo.".into();
        }
        self.avisos.site(i, site, agora);
        self.anotar("aviso", "sites", &format!("Conta {:02}: site bloqueado ({site})", i + 1));
        self.pedir(Efeito::Publicar);
    }

    /// Apaga os avisos de site que passaram do prazo.
    pub fn vencer_avisos(&mut self) {
        let agora = self.mundo.agora();
        self.avisos.vencer(agora);
        for i in 0..CONTAS {
            if !self.contas[i].aviso.is_empty() && venceu(self.contas[i].aviso_desde, agora) {
                self.contas[i].aviso.clear();
                self.pedir(Efeito::Publicar);
            }
        }
    }

    /// Título da janela: o que a pessoa precisa saber agora e, no fim, o nome do programa.
    pub fn titulo(&self, programa: &str) -> String {
        if self.bloqueado() {
            let falta = if self.bloqueio_completo() { "" } else { "BLOQUEIO INCOMPLETO | " };
            return format!("{falta}{programa}");
        }
        let sem_protecao: Vec<usize> = (0..CONTAS).filter(|&i| self.contas[i].sem_protecao).collect();
        self.avisos.titulo(programa, &sem_protecao)
    }

    /// Mensagem que ainda não foi mostrada. Quem chama precisa mostrá-la: ela não volta. Travado o app, ela espera.
    pub fn tomar_mensagem(&mut self) -> Option<String> {
        if self.bloqueado() {
            return None;
        }
        self.avisos.mensagem()
    }

    pub fn conta_em_foco(&mut self, i: usize) {
        if self.bloqueado() {
            return self.pedir(Efeito::FocarTela(Tela::Bloqueio)); // O teclado não pode ficar com um jogo que ninguém vê.
        }
        if self.contas[i].aberta && self.ultima != i {
            self.ultima = i;
            self.pedir(Efeito::Organizar);
            self.pedir(Efeito::Publicar);
        }
    }

    /// Abre as contas ligadas. Chamado quando as travas de cada uma já estão no lugar.
    pub fn conta_pronta(&mut self, i: usize) {
        if self.contas[i].aberta {
            self.pedir(Efeito::Som { conta: i, mudo: self.bloqueado() || sim(&self.config["muted"][i]) });
        }
        // Antes de o jogo abrir: o que a /hunt põe na página só entra em página nova, e sem saber o que o perfil tem ligado o
        // jogo não abre. O perfil de uma conta desligada também é conferido.
        if !self.acertar_antes_de_abrir(i) && self.contas[i].aberta {
            self.pedir(Efeito::Abrir(i));
        }
    }

    /// As proteções não ligaram: o jogo não abre nesta conta.
    pub fn conta_sem_protecao(&mut self, i: usize, motivo: &str) {
        self.anotar("erro", "conta", &format!("Conta {:02}: as proteções não ligaram ({motivo}); o jogo não foi aberto.", i + 1));
        if !self.contas[i].aberta {
            return; // Desligada pela pessoa: o aviso aparece se ela ligar a conta.
        }
        self.nao_abrir(i, "Não abri o jogo: as proteções não ligaram.");
        self.avisos.sem_protecao(i);
        self.acertar_conta(i, None, false);
        self.pedir(Efeito::Publicar);
    }

    /// A conta fica ligada nas preferências e com o jogo fechado, com o motivo à vista. Desligar e ligar a conta tenta de novo.
    pub(crate) fn nao_abrir(&mut self, i: usize, motivo: &str) {
        self.contas[i].aberta = false;
        self.contas[i].sem_protecao = true;
        self.contas[i].situacao = motivo.into();
        self.esquecer_avisos(i);
    }

    // ---- leitura do jogo ----

    /// A leitura das mensagens ligou, ou não, na página da conta. Sem ela o jogo abre igual, só sem parte dos números.
    pub fn leitura_ligada(&mut self, i: usize, r: Result<(), String>) {
        self.vigiando[i] = r.is_ok();
        if let Err(e) = r {
            self.anotar("aviso", "vigia", &format!("Conta {:02}: a leitura do jogo não ligou ({e})", i + 1));
        }
        self.pedir(Efeito::Publicar);
    }

    /// Mensagem de rede da página de uma conta. Chegam muitas: a tela só muda na próxima consulta, como no app atual.
    pub fn rede(&mut self, i: usize, metodo: &str, dados: &str) {
        if self.contas[i].aberta {
            let (agora, mono) = (self.mundo.agora(), self.mundo.mono());
            let novos = self.contas[i].leitura.rede(metodo, dados, agora, mono);
            for tipo in self.contas[i].leitura.tomar_gravacoes() {
                self.guardados.registrar(i, tipo, agora, self.mundo.fuso());
            }
            // Como o `observe` do app atual: cada quadro do jogo confere se a conta está na Torre hoje.
            self.marcar_torre_feita(i, agora);
            self.acontecimentos(i, novos);
        }
    }

    /// Passaram 20 s: consulta todas as contas. Chamado cerca de uma vez por segundo.
    pub fn bater(&mut self) {
        self.conferir_ociosidade();
        self.repetir_esconder();
        self.repetir_energia();
        let agora = self.mundo.mono();
        // A primeira também espera: antes disso a página ainda está abrindo e pareceria estar no login.
        if agora - *self.ultima_consulta.get_or_insert(agora) >= leitura::CONSULTA_MS {
            self.consultar_todas();
        }
        if agora - self.ultima_gravacao >= GRAVAR_MS {
            self.ultima_gravacao = agora;
            self.gravar_guardados();
        }
        if self.relatorio.as_ref().and_then(|r| r.gravar_em).is_some_and(|t| agora >= t) {
            self.guardar_relatorio();
        }
        self.bater_avisos();
        if !self.medindo() {
            self.pedi_medida = None;
            self.esquecer_medida();
        } else if self.pedi_medida.is_none_or(|t| agora - t >= MEDIR_MS) {
            self.pedi_medida = Some(agora);
            self.pedir(Efeito::Medir);
        }
        // As lives vigiam a memória delas mesmo sem ninguém olhando o rodapé: medida por conta delas.
        if self.lives_buscando() && !self.bloqueado() {
            if self.lives_ultimo_tick.is_none_or(|t| agora - t >= f64::from(INTERVALO_MS)) {
                self.lives_ultimo_tick = Some(agora);
                self.lives_tick();
            }
            if self.lives_pedi_medida.is_none_or(|t| agora - t >= MEDIR_MS) {
                self.lives_pedi_medida = Some(agora);
                self.pedir(Efeito::Medir);
            }
        } else {
            self.lives_ultimo_tick = None;
            self.lives_pedi_medida = None;
        }
    }

    /// `updateMetrics`: só mede com alguém podendo ver o rodapé ou o relatório.
    fn medindo(&self) -> bool {
        self.relatorio.is_some() || (self.visivel && !self.barra_oculta)
    }

    fn esquecer_medida(&mut self) {
        if !self.uso.is_null() {
            self.uso = Value::Null;
            self.contas.iter_mut().for_each(|c| c.memoria = None);
            self.pedir(Efeito::PublicarMedida);
        }
    }

    /// Resposta de [`Efeito::Medir`]. `nucleos`: processadores da máquina.
    /// As janelas das lives (janela → processo) e a RAM livre alimentam o vigia de memória delas,
    /// mesmo quando ninguém está olhando o rodapé.
    pub fn medida(&mut self, r: Result<(Processos, Vec<(Janela, Option<u32>)>, Option<f64>), String>, nucleos: usize) {
        if let Ok((p, janelas, livre)) = &r {
            self.lives_metricas = p.todos.iter().map(|x| (x.pid, x.memoria.map(|b| b as f64 / 1_048_576.0))).collect();
            self.lives_livre = *livre;
            // A lista inteira troca: uma janela fechada não deixa o processo dela para trás.
            self.lives_pids = janelas.iter().filter_map(|(janela, pid)| Some((*janela, (*pid)?))).collect();
        }
        let r = r.map(|(p, _, _)| p);
        if !self.medindo() {
            return; // Chegou depois de a janela sair da tela.
        }
        let mono = self.mundo.mono();
        match r {
            Ok(mut p) => {
                // Conta desligada fica com uma página vazia aberta: não é uso da conta (o total a inclui).
                p.contas.iter_mut().zip(&self.contas).filter(|(_, c)| !c.aberta).for_each(|(pid, _)| *pid = None);
                self.uso = self.medidor.medir(&p, nucleos, mono, self.mundo.agora());
                for (i, c) in self.contas.iter_mut().enumerate().filter(|(_, c)| c.aberta) {
                    c.memoria = self.uso["accounts"][i]["memory"].as_f64().map(f64::round);
                    if c.memoria.is_some() && c.memoria_base.is_none() && c.aberta_em.is_some_and(|t| mono - t >= BASE_DE_MEMORIA_MS) {
                        c.memoria_base = c.memoria;
                    }
                }
                self.medida_falhou = false;
            }
            // O registro recebe só a primeira falha; a tela volta a dizer que está esperando.
            Err(e) => {
                self.esquecer_medida();
                if !std::mem::replace(&mut self.medida_falhou, true) {
                    self.anotar("aviso", "memoria", &format!("Não foi possível medir CPU e memória ({e})"));
                }
            }
        }
        self.pedir(if self.pagina == "contas" { Efeito::PublicarMedida } else { Efeito::Publicar });
    }

    /// Falha de qualquer recarga pedida ao app (pela pessoa ou pela saúde da página).
    pub fn recarga_falhou(&mut self, i: usize, motivo: &str) {
        self.contas[i].aviso.clear();
        self.contas[i].situacao = "Falha ao recarregar.".into();
        self.anotar("aviso", "conta", &format!("Conta {:02}: não foi possível recarregar ({motivo})", i + 1));
        self.pedir(Efeito::Publicar);
    }

    /// Resultado de [`Efeito::ManterAcordado`] no Windows. Recusou ligar: a opção volta a ficar desligada. Recusou soltar
    /// (a caixa desmarcada ou um perfil desfeito): a escolha da pessoa continua gravada, a tela mostra a opção ligada
    /// enquanto o Windows a segurar, e o pedido se repete em [`Nucleo::bater`] até ele soltar.
    pub fn manter_acordado_resultado(&mut self, ligado: bool, r: Result<(), String>) {
        match r {
            Ok(()) => {
                if self.energia_presa.take().is_some() {
                    if !ligado {
                        self.anotar("info", "energia", "O Windows soltou o impedimento de suspensão.");
                    }
                    self.pedir(Efeito::Publicar);
                }
            }
            Err(e) if ligado => {
                let texto = format!("Não foi possível impedir a suspensão do Windows ({e}). A opção voltou a ficar desligada.");
                self.anotar("aviso", "energia", &texto);
                self.recusa_do_windows = Some(texto);
                if sim(&self.config["keepAwake"]) {
                    self.mudar_mesmo_sem_gravar(|c| c["keepAwake"] = false.into());
                    self.pedir(Efeito::Publicar);
                }
            }
            Err(e) => {
                let texto = format!("Não foi possível soltar o impedimento de suspensão do Windows ({e}). O app continua tentando; fechar o programa também solta.");
                if self.energia_presa.replace(self.mundo.mono() + REPETIR_ENERGIA_MS).is_none() {
                    self.anotar("aviso", "energia", &texto);
                    self.pedir(Efeito::Publicar);
                }
                self.recusa_do_windows = Some(texto);
            }
        }
    }

    /// O computador está impedido de suspender? Pela opção, ou porque o Windows ainda não soltou.
    pub(crate) fn acordado(&self) -> bool {
        sim(&self.config["keepAwake"]) || self.energia_presa.is_some()
    }

    fn repetir_energia(&mut self) {
        let agora = self.mundo.mono();
        if !sim(&self.config["keepAwake"]) && self.energia_presa.is_some_and(|t| agora >= t) {
            self.energia_presa = Some(agora + REPETIR_ENERGIA_MS);
            self.pedir(Efeito::ManterAcordado(false));
        }
    }

    /// Resultado de [`Efeito::Bandeja`] no Windows: sem ícone, "Fechar = esconder na bandeja" volta a ficar desligada.
    pub fn bandeja_resultado(&mut self, ligada: bool, r: Result<(), String>) {
        let Err(e) = r else { return };
        if !ligada {
            self.anotar("aviso", "bandeja", &format!("Não foi possível tirar o ícone da bandeja ({e})"));
            return;
        }
        let texto = format!("Não foi possível criar o ícone da bandeja ({e}). A opção Fechar = esconder na bandeja voltou a ficar desligada.");
        self.anotar("aviso", "bandeja", &texto);
        self.recusa_do_windows = Some(texto);
        if sim(&self.config["trayMode"]) {
            self.mudar_mesmo_sem_gravar(|c| c["trayMode"] = false.into());
            self.pedir(Efeito::Publicar);
        }
    }

    /// O Windows não deixou esconder a janela na bandeja: ela continua à vista, e a visibilidade não muda.
    pub fn janela_nao_escondeu(&mut self, motivo: &str) {
        self.anotar("aviso", "janela", &format!("Não foi possível esconder a janela na bandeja ({motivo}); ela continua à vista."));
    }

    fn gravar_guardados(&mut self) {
        let sorteio = self.mundo.sorteio(6);
        let r = self.guardados.descarregar(&sorteio);
        // Tenta de novo a cada 5 s; o registro recebe só a primeira falha.
        if let (Err(e), false) = (&r, self.gravacao_falhou) {
            self.anotar("aviso", "resumo", &format!("Falha ao salvar o histórico ou os raros ({e})"));
        }
        self.gravacao_falhou = r.is_err();
    }

    /// Janela à vista (visível e não minimizada). Escondida ou minimizada, não conta como tempo assistido.
    /// Devolve se mudou, para quem precisa refazer o desenho (o modo econômico visual depende disto).
    pub fn janela_visivel(&mut self, visivel: bool) -> bool {
        let mudou = self.visivel != visivel;
        self.visivel = visivel;
        // `updateMetrics`: escondida (e sem o relatório aberto), a tela não guarda números velhos no rodapé.
        if mudou && !visivel && self.relatorio.is_none() {
            self.esquecer_medida();
        }
        mudou
    }

    /// `hiddenEconomy.shouldHide(config.hiddenEconomy, win)`: a janela escondida ou minimizada conta como fora de foco.
    pub fn jogos_escondidos(&self) -> bool {
        hidden_economy::should_hide(&self.config["hiddenEconomy"], self.visivel, false)
    }

    /// O que a economia faz com as páginas das contas: `Some(true)` mostrar, `Some(false)` esconder, `None` não mexer.
    /// Travado, nunca mostrar: o `show` da webview traria de volta o quadro que [`Efeito::Esconder`] tirou da tela. Destravar
    /// pede [`Efeito::Organizar`], que acerta o que ficou para trás.
    pub fn mostrar_jogos(&self) -> Option<bool> {
        let mostrar = !self.jogos_escondidos();
        (!mostrar || !self.bloqueado()).then_some(mostrar)
    }

    fn consultar_todas(&mut self) {
        self.ultima_consulta = Some(self.mundo.mono());
        for i in 0..CONTAS {
            if self.contas[i].aberta && !self.consultar(i) {
                self.avaliar_regras(i, &json!({ "missing": true }));
            }
            self.diagnosticar(i);
        }
    }

    /// Consulta a página da conta, se a consulta anterior já respondeu.
    fn consultar(&mut self, i: usize) -> bool {
        self.marcar_rodada_do_passe(self.fichas);
        self.fichas += 1;
        let livre = self.contas[i].leitura.consultar(self.fichas);
        if livre {
            self.pedir(Efeito::Consultar { conta: i, ficha: self.fichas });
        }
        livre
    }

    /// O `diagnose` de `src/main.js`: o resultado da consulta vai para o registro quando muda. Explica um "—" na tela.
    fn diagnosticar(&mut self, i: usize) {
        if let Some(situacao) = self.contas[i].leitura.tomar_diagnostico() {
            let visivel = self.desenho().contas[i].is_some();
            let texto = format!("Conta {:02}: {situacao}; visível={visivel} leve={} vigia={}", i + 1, sim(&self.config["lightMode"]), self.vigiando[i]);
            self.anotar("info", "vigia", &texto);
        }
    }

    /// [`Efeito::Consultar`] não foi feito: a página da conta está trocando.
    pub fn consulta_adiada(&mut self, i: usize, ficha: u64) {
        if self.contas[i].leitura.abrindo(ficha) {
            self.diagnosticar(i);
            self.avaliar_regras(i, &json!({ "missing": true }));
        }
    }

    /// Resposta de [`Efeito::Consultar`]; None = a página não respondeu.
    pub fn consulta(&mut self, i: usize, ficha: u64, texto: Option<&str>) {
        self.respondida(i, ficha, texto, true);
    }

    /// A página não é do jogo (login): nada rodou nela, e quem responde a [`Efeito::Consultar`] é o próprio app.
    pub fn consulta_fora_do_jogo(&mut self, i: usize, ficha: u64) {
        self.respondida(i, ficha, Some(r#"{"inGame":false}"#), false);
    }

    fn respondida(&mut self, i: usize, ficha: u64, texto: Option<&str>, pela_pagina: bool) {
        let agora = self.mundo.agora();
        let lida = self.ler_com_estoque(i, |l, avisar, resumo| l.resposta(ficha, texto, agora, avisar, resumo));
        self.diagnosticar(i);
        let (estoque, novos) = match lida {
            Lida::Velha => return,
            Lida::Falhou => return self.avaliar_regras(i, &json!({ "missing": true })),
            Lida::Nova { estoque, novos } => (estoque, novos),
        };
        // A página respondeu: se estava travada, voltou (o `responsive` do app atual). O mesmo com a rede de volta: sem
        // isto, o cartão de queda ficaria por cima do jogo até alguém recarregar. Uma página de erro também responde, e
        // continua precisando da recarga: só o jogo na tela a desmente. No login quem responde é o app, com a página travada
        // ou não: nenhuma dessas respostas encerra uma trava, nem se a rede caiu e voltou no meio dela.
        let c = &mut self.contas[i];
        c.travada &= !pela_pagina;
        let saude = c.saude.estado();
        let voltou = match saude.message.as_str() {
            SEM_RESPONDER => true,
            SEM_REDE => self.mundo.online(),
            _ => false,
        };
        if saude.problem && voltou && !c.travada && (!c.pagina_ruim || c.leitura.no_jogo()) {
            self.cuidar(i, |s, ctx| s.carregada(ctx));
        }
        self.avisar_estoque(i, estoque);
        self.avaliar_regras(i, &self.contas[i].leitura.para_as_regras());
        let vendo = self.visivel && self.desenho().contas[i].is_some();
        self.guardados.amostra(i, texto.unwrap_or_default(), vendo, agora, self.contas[i].abertura, self.mundo.fuso());
        self.acontecimentos(i, novos);
        self.conferir_voto(i);
        self.conferir_lives();
        self.pedir(Efeito::Publicar);
    }

    /// Conexões do jogo que abriram e fecharam na conta, para a conferência automática.
    pub fn conexoes(&self, i: usize) -> (u64, u64) {
        self.contas[i].leitura.conexoes()
    }

    /// Resposta da janela de salvar: `true` se o CSV foi gravado, `false` se a pessoa desistiu. A de uma operação de antes do
    /// bloqueio não vale, nem depois de destravar, e não toca na que estiver aberta agora.
    pub fn exportar(&mut self, operacao: u64, escolha: Result<Escolha, String>) -> Result<Value, String> {
        let Some((_, antes)) = self.exportando.take_if(|(aberta, _)| *aberta == operacao) else { return invalido(BLOQUEADO) };
        let privado = sim(&self.config["privateAlerts"]);
        let r = escolha.and_then(|e| self.guardados.exportar(antes, &e, privado, self.quantas(), self.mundo.agora(), self.mundo.fuso()));
        // A tela mostra um texto só para qualquer falha: o motivo fica no registro, sem o caminho escolhido.
        if let Err(e) = &r {
            self.anotar("aviso", "historico", &format!("O CSV não foi gravado ({e})"));
        }
        r.map(Value::from)
    }

    /// O que a pessoa escolher na janela de salvar aberta não vale mais.
    pub(crate) fn esquecer_exportacao(&mut self) {
        self.exportando = None;
    }

    /// O que a pessoa escolher na janela do backup aberta não vale mais.
    pub(crate) fn esquecer_backup(&mut self) {
        self.backup_espera = None;
        self.reiniciando_para_backup = false; // O pedido que não saiu foi cancelado: depois da senha dá para pedir de novo.
    }

    fn preparar_ambiente_backup(&mut self, agora: f64) {
        // O máximo de temporários numa operação é dois (cópia de segurança e preferências).
        let sorteios: Vec<String> = (0..4).map(|_| self.mundo.sorteio(6)).collect();
        let ambiente = &mut self.backup.ambiente;
        ambiente.agora = agora;
        ambiente.sorteios.clear();
        ambiente.sorteios.extend(sorteios);
        ambiente.logs.clear();
    }

    fn drenar_logs_backup(&mut self) {
        for (erro, mensagem) in std::mem::take(&mut self.backup.ambiente.logs) {
            self.anotar(if erro { "erro" } else { "info" }, "backup", &mensagem);
        }
    }

    /// `backup-export`, `backup-preview`, `backup-apply` e `backup-restart`.
    fn do_backup(&mut self, nome: &str) -> Result<Value, String> {
        match nome {
            "backup-export" | "backup-preview" => {
                if self.backup_espera.is_some() {
                    return invalido("A janela do backup já está aberta.");
                }
                let (abrir, dialogo, espera) = if nome == "backup-export" {
                    let (agora, fuso) = (self.mundo.agora(), self.mundo.fuso());
                    let arquivo = backup_file_name(agora, fuso);
                    let caminho_padrao = match self.mundo.pasta_downloads().filter(|p| !p.is_empty()) {
                        Some(pasta) => Path::new(&pasta).join(&arquivo).to_string_lossy().into_owned(),
                        None => arquivo,
                    };
                    (
                        false,
                        Dialogo {
                            titulo: "Salvar backup das configurações",
                            caminho_padrao,
                            filtro_nome: "Backup do PokeIdle Multi",
                            extensoes: ["json"],
                        },
                        EsperaBackup::Exportar,
                    )
                } else {
                    (
                        true,
                        Dialogo {
                            titulo: "Abrir backup das configurações",
                            caminho_padrao: String::new(),
                            filtro_nome: "Backup do PokeIdle Multi",
                            extensoes: ["json"],
                        },
                        EsperaBackup::Previa,
                    )
                };
                self.fichas += 1;
                self.backup_espera = Some((self.fichas, espera));
                self.pedir(Efeito::EscolherArquivoBackup { operacao: self.fichas, abrir, dialogo });
                Ok(Value::Null)
            }
            "backup-apply" => {
                self.preparar_ambiente_backup(self.mundo.agora());
                // Ainda sem arquivo (primeira abertura): grava o que está valendo antes, para o arquivo novo não nascer só com
                // o que veio do backup e mudar o resto ao reabrir (o assistente inicial contaria como concluído).
                if self.backup.previa_valida() && !self.preferencias.caminho().exists() {
                    self.salvar()?;
                }
                let atual = crate::js::para_js(&self.config);
                let r = self.backup.apply(Some(&atual));
                self.drenar_logs_backup();
                match r {
                    Ok(()) => {
                        self.pedir(Efeito::Publicar);
                        Ok(json!({ "ok": true, "reiniciar": true }))
                    }
                    Err(e) => Err(e),
                }
            }
            "backup-restart" => {
                if self.reiniciando_para_backup {
                    return Ok(Value::Null);
                }
                self.reiniciando_para_backup = true;
                self.anotar("info", "backup", "Reinício para valer o backup aplicado");
                self.pedir(Efeito::Reiniciar);
                Ok(Value::Null)
            }
            _ => invalido(INVALIDO),
        }
    }

    /// Resposta da janela do backup: exporta, confere o arquivo ou devolve a recusa. A de uma operação de antes do
    /// bloqueio não vale, e nada é gravado se o app travou nesse meio-tempo.
    pub fn backup_escolheu(&mut self, operacao: u64, escolha: Result<Escolha, String>) -> Result<Value, String> {
        if self.bloqueado() {
            return Err(BLOQUEADO.into());
        }
        let Some((_, tipo)) = self.backup_espera.take_if(|(aberta, _)| *aberta == operacao) else {
            return invalido(BLOQUEADO);
        };
        let escolha = escolha?;
        let cancelado = escolha.cancelado;
        let Some(caminho) = escolha.caminho.filter(|c| !c.is_empty() && !cancelado) else {
            let (mensagem, resposta) = match tipo {
                EsperaBackup::Exportar => ("Exportação cancelada", json!("cancelado")),
                EsperaBackup::Previa => ("Prévia cancelada", json!({ "ok": false, "quantas": 0, "descartadas": 0, "erro": "cancelado" })),
            };
            self.anotar("info", "backup", mensagem);
            return Ok(resposta);
        };
        self.preparar_ambiente_backup(self.mundo.agora());
        let resposta = match tipo {
            EsperaBackup::Exportar => match self.backup.export_to(&caminho) {
                Ok(_) => Ok(json!(caminho)),
                Err(e) => Err(e),
            },
            EsperaBackup::Previa => {
                let p = self.backup.preview_from(&caminho);
                Ok(json!({ "ok": p.ok, "quantas": p.quantas, "descartadas": p.descartadas, "erro": p.erro, "trazidas": p.trazidas, "mantidas": p.mantidas }))
            }
        };
        self.drenar_logs_backup();
        resposta
    }

    // ---- relatório flutuante ----

    /// Onde criar a janela do relatório e se ela é a faixa mini. `areas`: ver [`relatorio::normalizar`].
    pub fn lugar_do_relatorio(&self, areas: &[[f64; 4]]) -> (Lugar, bool) {
        let mini = sim(&self.config["miniReport"]);
        (relatorio::normalizar(&self.config["reportBounds"], areas, mini, self.ordem().len()), mini)
    }

    /// A janela do relatório abriu, mudou de lugar ou de tamanho.
    pub fn relatorio_movido(&mut self, agora_em: Lugar, areas: &[[f64; 4]]) {
        let (mini, contas, mono) = (sim(&self.config["miniReport"]), self.ordem().len(), self.mundo.mono());
        if let Some(r) = &mut self.relatorio {
            // Sem a marca do modo: vale a posição e, no relatório normal, também o tamanho.
            r.lugar = Some(relatorio::normalizar(&agora_em.salvo(false), areas, mini, contas));
            r.gravar_em = Some(mono + GRAVAR_RELATORIO_MS);
        }
    }

    /// A janela não pôde ser criada: a tela volta a dizer que o relatório está fechado.
    pub fn relatorio_nao_abriu(&mut self, motivo: &str) {
        self.relatorio = None;
        self.anotar("erro", "janela", &format!("O relatório flutuante não abriu ({motivo})"));
        self.pedir(Efeito::Publicar);
    }

    pub fn relatorio_aberto(&self) -> bool {
        self.relatorio.is_some()
    }

    /// Falha ao gravar o lugar não impede fechar.
    fn guardar_relatorio(&mut self) {
        let mini = sim(&self.config["miniReport"]);
        let Some(r) = &mut self.relatorio else { return };
        r.gravar_em = None;
        let Some(novo) = r.lugar.map(|l| l.salvo(mini)) else { return };
        if self.config["reportBounds"] != novo {
            let _ = self.mudar(|c| c["reportBounds"] = novo);
        }
    }

    fn abrir_relatorio(&mut self) {
        self.relatorio = Some(relatorio::Aberto::default());
        self.pedir(Efeito::AbrirRelatorio);
        self.pedir(Efeito::Publicar);
    }

    /// Pelo botão das telas ou pelo X da janela.
    pub fn fechar_relatorio(&mut self) {
        if self.relatorio.is_some() {
            self.guardar_relatorio();
            self.relatorio = None;
            self.pedir(Efeito::FecharRelatorio);
            self.pedir(Efeito::Publicar);
        }
    }

    fn alternar_relatorio(&mut self) {
        if self.relatorio.is_some() { self.fechar_relatorio() } else { self.abrir_relatorio() }
    }

    /// `changeMiniReport`: a faixa não tem moldura, então a troca de modo cria outra janela. Também abre o relatório fechado.
    fn mudar_relatorio_mini(&mut self, mini: bool) -> Result<(), String> {
        let antes = sim(&self.config["miniReport"]);
        if antes != mini {
            let lugar = self.relatorio.as_ref().and_then(|r| r.lugar).map(|l| l.salvo(antes));
            self.mudar(|c| {
                c["miniReport"] = mini.into();
                if let Some(l) = lugar {
                    c["reportBounds"] = l;
                }
            })?;
            if self.relatorio.is_some() {
                self.pedir(Efeito::FecharRelatorio);
            }
        } else if self.relatorio.is_some() {
            return Ok(());
        }
        self.abrir_relatorio();
        Ok(())
    }

    fn do_relatorio(&mut self, nome: &str, valor: Option<&Value>) -> Result<Value, String> {
        match nome {
            _ if self.relatorio.is_none() => return invalido(INVALIDO),
            "report-open" if valor.is_none() => {
                self.pedir(Efeito::MostrarJanela);
                self.pedir(Efeito::Publicar);
            }
            "report-mini" if command_guard::allowed("ui", &nome.into(), valor, false) => self.mudar_relatorio_mini(valor.is_some_and(sim))?,
            "report-focus" => self.mostrar_conta(self.no_ar(valor).ok_or(INVALIDO)?),
            _ => return invalido(INVALIDO),
        }
        Ok(Value::Null)
    }

    // ---- pedidos das telas ----

    pub(crate) fn quantas(&self) -> usize {
        if self.config["accountCount"] == 3 { 3 } else { 4 }
    }

    /// Contas na ordem em que aparecem na grade.
    pub(crate) fn ordem(&self) -> Vec<usize> {
        self.config["order"].as_array().into_iter().flatten().filter_map(conta).filter(|&i| i < self.quantas()).collect()
    }

    pub(crate) fn zoom_de(&self, i: usize) -> f64 {
        let qual = if self.selecionada.is_none() { "zoom" } else { "zoomFull" };
        self.config[qual][i].as_f64().unwrap_or(1.0)
    }

    /// Conta que existe, está no modo atual e com o jogo aberto.
    fn no_ar(&self, v: Option<&Value>) -> Option<usize> {
        v.and_then(conta).filter(|&i| i < self.quantas() && self.contas[i].aberta)
    }

    /// Atende um pedido. `valor` é None quando a tela não mandou nada (`undefined`).
    pub fn comando(&mut self, tela: Tela, nome: &str, valor: Option<&Value>) -> Result<Value, String> {
        self.recusa_do_windows = None; // Travado também: uma recusa da abertura não é resposta da senha.
        if self.bloqueado() {
            return self.comando_travado(tela, nome, valor); // Antes de tudo: nenhum outro caminho confere a senha.
        }
        if catalogo::falta(nome) {
            return invalido(NAO_DISPONIVEL);
        }
        if catalogo::proibido(nome) {
            return invalido(catalogo::PROIBIDO);
        }
        if !catalogo::funciona(nome) {
            return invalido(INVALIDO);
        }
        match tela {
            Tela::Principal => self.da_principal(nome, valor),
            Tela::Trilho => self.do_trilho(nome, valor),
            Tela::Controles => self.dos_controles(nome),
            Tela::VoltarAoGrid if nome == "back-grid" => {
                if self.barra_oculta && self.selecionada.is_some() {
                    self.selecionar(None);
                }
                Ok(json!({ "selected": self.selecionada }))
            }
            Tela::Cartao(i) => self.do_cartao(i, nome, valor),
            Tela::Rodape if command_guard::allowed("status", &nome.into(), valor, false) => {
                self.alternar_relatorio();
                Ok(Value::Null)
            }
            Tela::Relatorio => self.do_relatorio(nome, valor),
            Tela::Rodape | Tela::VoltarAoGrid | Tela::Bloqueio => invalido(INVALIDO),
        }
    }

    /// A resposta que a tela recebe, depois de a janela aplicar os efeitos do pedido `r`. O Windows pode ter recusado
    /// uma opção no caminho: a tela recebe o motivo (e pede o estado de novo) ou o estado de agora, nunca o de antes.
    pub fn resposta_depois_dos_efeitos(&mut self, r: Result<Value, String>) -> Result<Value, String> {
        let v = r?;
        if let Some(recusa) = self.recusa_do_windows.take() {
            return Err(recusa);
        }
        // Só a resposta que é o estado inteiro envelhece; as outras (registro, histórico) passam como estão.
        let estado = v["accounts"].is_array() && v["viewMode"].is_string();
        Ok(if estado { self.estado() } else { v })
    }

    pub(crate) fn mudou_a_tela(&mut self) {
        self.pedir(Efeito::Organizar);
        self.pedir(Efeito::Publicar);
    }

    fn fechar_paineis(&mut self) {
        self.menu = None;
        self.pagina = "contas";
    }

    fn abrir_secao(&mut self, secao: &str) {
        self.menu = None;
        // O trilho "Farming" abre as lives no app: o vigia da Kick/Twitch no navegador não existe nesta versão.
        let secao = match secao {
            "twitch" | "kick" | "farming" => "lives-app",
            outra => outra,
        };
        self.pagina = pagina_da_secao(secao);
        let serie = self.pedido_secao.as_ref().map_or(0, |p| p.serie) + 1;
        self.pedido_secao = Some(PedidoDeSecao { secao: secao.into(), serie });
        self.consultar_todas(); // Quem abre um painel vê números de agora.
    }

    /// Muda a conta ampliada (None = grade). O zoom muda junto: cada modo tem o seu.
    fn selecionar(&mut self, alvo: Option<usize>) {
        self.selecionada = alvo;
        for i in (0..CONTAS).filter(|&i| self.contas[i].aberta).collect::<Vec<_>>() {
            self.pedir(Efeito::Zoom { conta: i, fator: self.zoom_de(i) });
        }
        if let Some(i) = alvo {
            self.ultima = i;
        }
        self.mudou_a_tela();
        if let Some(i) = alvo {
            self.pedir(Efeito::FocarConta(i));
        }
    }

    /// `focusAccount`: mostra a janela e amplia a conta.
    pub(crate) fn mostrar_conta(&mut self, i: usize) {
        self.pedir(Efeito::MostrarJanela);
        self.fechar_paineis();
        self.selecionar(Some(i));
    }

    fn recolher(&mut self, qual: &str, valor: Option<&Value>) -> Result<(), String> {
        let novo = ui_layout::normalize_rail(&json!({ "collapsed": valor }));
        self.mudar(|c| c[qual] = novo)?;
        self.mudou_a_tela();
        Ok(())
    }

    pub(crate) fn recarregar(&mut self, i: usize, sem_cache: bool) {
        self.contas[i].aviso.clear();
        self.contas[i].situacao = if sem_cache { "Buscando versão nova…" } else { "Recarregando…" }.into();
        self.cuidar(i, |s, ctx| s.manual(ctx));
        self.pedir(Efeito::Recarregar { conta: i, sem_cache });
    }

    fn do_trilho(&mut self, nome: &str, valor: Option<&Value>) -> Result<Value, String> {
        if !command_guard::allowed("rail", &nome.into(), valor, false) {
            return invalido(INVALIDO);
        }
        match nome {
            "report-focus" => match self.no_ar(valor) {
                Some(i) => self.mostrar_conta(i),
                None => return invalido("Conta indisponível"),
            },
            "rail-collapse" => self.recolher("rail", valor)?,
            "report-toggle" => self.alternar_relatorio(),
            "close-panels" => {
                self.fechar_paineis();
                self.mudou_a_tela();
            }
            _ => {
                self.abrir_secao(valor.and_then(Value::as_str).unwrap_or_default());
                self.mudou_a_tela();
                self.pedir(Efeito::FocarTela(Tela::Principal));
            }
        }
        Ok(Value::Null)
    }

    fn dos_controles(&mut self, nome: &str) -> Result<Value, String> {
        match nome {
            "state" => {}
            // Esconder a barra também fecha as configurações, que ficam nela.
            "toggle-header" => {
                self.barra_oculta = !self.barra_oculta;
                if self.barra_oculta {
                    self.fechar_paineis();
                }
                self.mudou_a_tela();
            }
            _ => return invalido(INVALIDO),
        }
        Ok(json!({ "appearance": self.config["appearance"], "headerHidden": self.barra_oculta }))
    }

    fn do_cartao(&mut self, dele: usize, nome: &str, valor: Option<&Value>) -> Result<Value, String> {
        if self.pagina != "contas" || self.menu.is_some() {
            return invalido("Cartão inativo");
        }
        if self.selecionada.is_none() && self.caidas[dele].is_some() && command_guard::allowed("recovery", &nome.into(), valor, false) {
            self.no_ar(Some(&dele.into())).ok_or("Conta indisponível")?;
            if nome == "recovery-browser" {
                // Escolher Chrome, Edge ou Firefox por conta é da etapa 4: até lá, o padrão do computador, como a tela mostra.
                self.pedir(Efeito::AbrirNavegador(navegacao::para_o_navegador(&self.config)?));
            } else {
                self.recarregar(dele, false);
            }
            return Ok(Value::Null);
        }
        if self.selecionada == Some(dele) && !self.barra_oculta && command_guard::allowed("focus-column", &nome.into(), valor, false) {
            if nome == "focus-collapse" {
                self.recolher("focusColumn", valor)?;
                return Ok(Value::Null);
            }
            return match self.no_ar(valor) {
                Some(i) if i != dele && !sim(&self.config["focusColumn"]["collapsed"]) => {
                    self.mostrar_conta(i);
                    Ok(Value::Null)
                }
                _ => invalido("Conta inválida"),
            };
        }
        let vale = nome == "light-focus" && self.caidas[dele].is_none() && self.selecionada.is_none() && self.no_ar(valor) == Some(dele) && self.plano_leve().1.contains(&dele);
        if !vale {
            return invalido(INVALIDO);
        }
        self.ultima = dele;
        self.mudou_a_tela();
        self.pedir(Efeito::FocarConta(dele));
        Ok(Value::Null)
    }

    fn da_principal(&mut self, nome: &str, valor: Option<&Value>) -> Result<Value, String> {
        let nada = Value::Null;
        let v = valor.unwrap_or(&nada);
        // `src/command-guard.js` só cobre parte dos pedidos; os outros são conferidos aqui, como em `src/main.js`.
        let permitido = |origem: &str| command_guard::allowed(origem, &nome.into(), valor, false);
        match nome {
            "state" => return Ok(self.estado()),
            "setup-open" | "setup-finish" => {
                if !permitido("ui") {
                    return invalido(INVALIDO);
                }
                if nome == "setup-finish" && !sim(&self.config["setupDone"]) {
                    self.mudar(|c| c["setupDone"] = true.into())?;
                }
                self.assistente = nome == "setup-open";
                self.mudou_a_tela();
            }
            "command-overlay" | "rail-collapse" | "focus-collapse" | "report-focus" => {
                if !permitido("ui") {
                    return invalido("Valor inválido");
                }
                match nome {
                    "command-overlay" => {
                        self.paleta = sim(v);
                        self.mudou_a_tela();
                    }
                    "report-focus" => match self.no_ar(valor) {
                        Some(i) => self.mostrar_conta(i),
                        None => return invalido("Conta indisponível"),
                    },
                    "focus-collapse" => self.recolher("focusColumn", valor)?,
                    _ => self.recolher("rail", valor)?,
                }
            }
            "account-menu" => {
                let alvo = conta(v);
                if !permitido("ui") || alvo.is_some_and(|i| i >= self.quantas()) {
                    return invalido("Conta inválida");
                }
                self.menu = alvo;
                self.pagina = "contas";
                self.mudou_a_tela();
            }
            "refresh-active" => {
                if !permitido("ui") {
                    return invalido(INVALIDO);
                }
                let ativa = self.selecionada.or(Some(self.ultima)).filter(|&i| self.contas[i].aberta);
                if let Some(i) = ativa.or_else(|| self.ordem().into_iter().find(|&i| self.contas[i].aberta)) {
                    self.recarregar(i, sim(v));
                }
            }
            "set-palette" | "set-density" | "set-text" | "set-motion" => {
                if !permitido("ui") {
                    return invalido("Aparência inválida");
                }
                let mut nova = self.config.clone();
                appearance::set_appearance(&mut nova, &nome[4..], v, || Ok(()))?;
                self.mudar(|c| c["appearance"] = nova["appearance"].take())?;
            }
            "open-section" => {
                if !permitido("rail") {
                    return invalido("Seção inválida");
                }
                self.abrir_secao(v.as_str().unwrap_or_default());
                self.mudou_a_tela();
            }
            "rail-indicators" => {
                let Some(n) = v["activity"].as_f64().filter(|n| n.fract() == 0.0 && (0.0..=registro::js::MAX_SEGURO).contains(n)) else {
                    return invalido("Valor inválido");
                };
                self.atividade = n as u64;
                self.pedir(Efeito::Publicar);
                return Ok(Value::Null);
            }
            "log-read" | "log-clear" | "log-open-folder" => {
                if !permitido("ui") {
                    return invalido(INVALIDO);
                }
                if nome == "log-open-folder" {
                    self.pedir(Efeito::AbrirPasta(self.registro.pasta().to_path_buf()));
                    return Ok(true.into());
                }
                if nome == "log-clear" && !self.registro.clear() {
                    return invalido("Não foi possível limpar o registro. Feche o arquivo de log aberto em outro programa e tente de novo.");
                }
                return Ok(self.registro.read(Some(LINHAS_DO_REGISTRO)).join("\n").into());
            }
            "history-read" => {
                let privado = sim(&self.config["privateAlerts"]);
                return self.guardados.ler_historico(valor, privado, self.quantas(), self.mundo.agora(), self.mundo.fuso());
            }
            "history-export" => {
                if self.exportando.is_some() {
                    return invalido("A janela de salvar já está aberta.");
                }
                let privado = sim(&self.config["privateAlerts"]);
                let (dialogo, antes) = self.guardados.comecar_exportacao(valor, privado, self.quantas(), self.mundo.agora(), self.mundo.fuso())?;
                self.fichas += 1;
                self.exportando = Some((self.fichas, antes));
                self.pedir(Efeito::EscolherArquivo { operacao: self.fichas, dialogo });
                return Ok(Value::Null);
            }
            "password-save" | "password-remove" | "password-now" => return self.da_senha(nome, valor),
            "rare-reset" => {
                if !permitido("ui") {
                    return invalido(INVALIDO);
                }
                let sorteio = self.mundo.sorteio(6);
                self.guardados.zerar_raros(&sorteio)?;
            }
            "report-toggle" => {
                if valor.is_some() {
                    return invalido(INVALIDO);
                }
                self.alternar_relatorio();
            }
            "report-mini" => {
                if !permitido("ui") {
                    return invalido(INVALIDO);
                }
                self.mudar_relatorio_mini(sim(v))?;
            }
            // A captura só importa para o atalho global, que ainda não existe.
            "shortcut-capture" => return if permitido("ui") { Ok(Value::Null) } else { invalido("Valor inválido.") },
            "shortcuts-save" => {
                if !permitido("ui") {
                    return invalido("Combinação inválida ou reservada.");
                }
                if sim(&v["enabled"]) {
                    return Err(format!("Atalho global: {}", NAO_DISPONIVEL.to_lowercase()));
                }
                self.mudar(|c| c["shortcuts"] = v.clone())?;
            }
            "identity" => {
                let (id, texto) = (conta(&v["id"]), v["name"].as_str().map(trim).unwrap_or_default().to_string());
                let Some(i) = id.filter(|_| !texto.is_empty() && comprimento(&texto) <= 24 && config::cor_valida(&v["color"])) else {
                    return invalido("Informe nome (até 24 caracteres) e cor válidos.");
                };
                self.mudar(|c| {
                    c["names"][i] = texto.into();
                    c["colors"][i] = v["color"].clone();
                })?;
            }
            "view-mode" => match v.as_str() {
                Some("foco") => {
                    let ordem = self.ordem();
                    let alvo = Some(self.ultima).filter(|i| ordem.contains(i) && self.contas[*i].aberta);
                    let Some(i) = alvo.or_else(|| ordem.into_iter().find(|&i| self.contas[i].aberta)) else {
                        return invalido("Nenhuma conta ligada.");
                    };
                    self.fechar_paineis();
                    self.selecionar(Some(i));
                }
                Some(modo @ ("grid" | "colunas")) => {
                    self.mudar(|c| c["viewMode"] = modo.into())?;
                    self.fechar_paineis();
                    self.selecionar(None);
                }
                _ => return invalido("Valor inválido"),
            },
            "grid" => {
                self.fechar_paineis();
                self.selecionar(None);
            }
            "address" => {
                if !v.is_null() && !v.is_boolean() {
                    return invalido("Valor inválido");
                }
                if v.as_bool().unwrap_or(self.pagina == "contas") {
                    self.abrir_secao("settings");
                } else {
                    self.pagina = "contas";
                    self.pedir(Efeito::FocarTela(Tela::Trilho));
                }
                self.mudou_a_tela();
            }
            "light-mode" => {
                if !v.is_boolean() {
                    return invalido("Valor inválido");
                }
                self.mudar(|c| c["lightMode"] = v.clone())?;
                self.mudou_a_tela();
            }
            "light-pin" => {
                let Some(i) = conta(&v["id"]).filter(|&i| i < self.quantas() && v["pinned"].is_boolean()) else { return invalido("Opção inválida.") };
                self.mudar(|c| c["lightPinned"][i] = v["pinned"].clone())?;
                self.mudou_a_tela();
            }
            "order" => self.trocar_lugar(v)?,
            "account-count" => {
                let Some(n) = v.as_f64().filter(|n| [3.0, 4.0].contains(n)) else { return invalido("Escolha 3 ou 4 contas.") };
                if n as usize != self.quantas() {
                    self.ligar(3, n == 4.0, n as usize)?;
                }
            }
            "enabled" => {
                let Some((i, liga)) = conta(&v["id"]).zip(v["enabled"].as_bool()) else { return invalido("Conta inválida") };
                if i >= self.quantas() {
                    return invalido("Escolha o modo de 4 contas primeiro.");
                }
                self.ligar(i, liga, self.quantas())?;
            }
            "url" => {
                if !url_policy::game_url(v) {
                    return invalido("Informe o endereço do jogo (https://pokeidle.io). Outros sites não abrem nesta versão.");
                }
                // Consulta e fragmento não ficam guardados nem seguem ao reabrir uma conta.
                let limpo = url_policy::game_url_clean(v);
                self.mudar(|c| c["url"] = limpo)?;
                for i in (0..CONTAS).filter(|&i| self.contas[i].aberta).collect::<Vec<_>>() {
                    self.pedir(Efeito::Abrir(i));
                }
            }
            "objective-add" | "objective-toggle" | "objective-remove" => self.objetivo(nome, v)?,
            "health-options" | "notify-options" | "notify-test" | "quiet-options" | "alert-rules" | "account-alerts" | "period-options" | "period-test" => {
                self.de_avisos(nome, valor)?;
            }
            "remote-options" | "remote-test" | "remote-discover" => self.do_celular(nome, valor)?,
            "keep-awake" | "tray-mode" | "start-with-windows" | "economy" | "hidden-economy" => {
                self.opcoes_do_app(nome, valor)?;
            }
            "focus" | "refresh" | "mute" | "zoom" => {
                let Some(i) = conta(&v["id"]) else { return invalido("Conta inválida") };
                if !self.contas[i].aberta {
                    return invalido("Ative esta conta em Configurações.");
                }
                self.na_conta(nome, i, v)?;
            }
            "profile-apply" | "profile-undo" => {
                if !permitido("ui") {
                    return invalido("Perfil inválido");
                }
                let (acordado_antes, economia_antes) = (sim(&self.config["keepAwake"]), sim(&self.config["economy"]));
                let retrato = retrato_de_perfis(&self.config);
                let mut novo = self.config.clone();
                if nome == "profile-apply" {
                    performance_profiles::apply(&mut novo, v)?;
                } else {
                    let Some(retrato) = &self.perfil_desfazer else {
                        return invalido("Nenhum perfil para desfazer");
                    };
                    restaurar_perfis(&mut novo, retrato);
                }
                // A recarga por memória não existe no app em Rust: nem o perfil liga, nem o desfazer traz.
                novo["memory"]["enabled"] = self.config["memory"]["enabled"].clone();
                self.mudar(|c| *c = novo)?;
                self.perfil_desfazer = if nome == "profile-apply" { Some(retrato) } else { None };
                // O que mudou age de verdade: impedir a suspensão na hora (`applyKeepAwake` do app atual) e o modo
                // econômico vale ao reabrir o programa. `layout()` no original: o modo leve se reorganiza com os
                // valores novos.
                let acordado = sim(&self.config["keepAwake"]);
                if acordado != acordado_antes {
                    self.pedir(Efeito::ManterAcordado(acordado));
                }
                if sim(&self.config["economy"]) != economia_antes {
                    self.anotar("info", "desempenho", "Modo econômico: a mudança vale ao reabrir o programa nesta versão.");
                }
                self.mudou_a_tela();
            }
            "daily-reminder" => {
                if !permitido("ui") {
                    return invalido("Opção inválida.");
                }
                let Some(i) = conta(&v["id"]) else { return invalido("Opção inválida.") };
                if i >= self.quantas() {
                    return invalido("Conta inválida");
                }
                match v["item"].as_str() {
                    Some("passe") => self.mudar(|c| c["passeRemind"][i] = v["remind"].clone())?,
                    Some("torre") => self.mudar(|c| {
                        if let Some(remind) = v.get("remind") {
                            c["torreAuto"]["remind"][i] = remind.clone();
                        }
                        if let Some(hour) = v.get("hour") {
                            c["torreAuto"]["remindHour"][i] = hour.clone();
                        }
                    })?,
                    _ => return invalido("Opção inválida."),
                }
            }
            "schedule-save" => {
                if !permitido("ui") {
                    return invalido("Agenda inválida.");
                }
                let Some(i) = conta(&v["id"]) else {
                    return invalido("Agenda inválida.");
                };
                if i >= self.quantas() {
                    return invalido("Agenda inválida.");
                }
                let pref = v["pref"].clone();
                self.mudar(|c| c["schedules"][i] = pref)?;
                // A agenda só é salva: quem acorda e dorme contas por horário é a parte do Windows (etapa de
                // bandeja/economia). Nada dispara na conta agora.
            }
            "release-notes-dismiss" => {
                if !permitido("ui") {
                    return invalido(INVALIDO);
                }
                if !self.novidades.is_empty() {
                    let versao = self.versao.clone();
                    self.mudar(|c| c["seenVersion"] = versao.into())?; // Sem gravar, as novidades continuam na tela.
                    self.novidades.clear();
                }
            }
            // Só deste app (a tela vem de `rust/app/ponte.js`): o relatório de memória por grupo, para ler e para copiar.
            "memory-report" | "memory-report-copy" => {
                if valor.is_some() {
                    return invalido(INVALIDO);
                }
                let texto = self.texto_da_memoria();
                if nome == "memory-report" {
                    return Ok(Value::String(texto));
                }
                let espera = self.adiar();
                self.copia_de_memoria = Some(espera);
                let geracao = self.trava.geracao();
                self.pedir(Efeito::CopiarTexto { espera, texto, geracao });
                return Ok(Value::Null);
            }
            "problem-report-copy" => {
                if !permitido("ui") {
                    return invalido(INVALIDO);
                }
                let texto = self.texto_do_problema();
                let espera = self.adiar();
                let geracao = self.trava.geracao();
                self.pedir(Efeito::CopiarTexto { espera, texto, geracao });
                return Ok(Value::Null);
            }
            "backup-export" | "backup-preview" | "backup-apply" | "backup-restart" => {
                if !permitido("ui") {
                    return invalido(INVALIDO);
                }
                return self.do_backup(nome);
            }
            nome if nome.starts_with("hunt-") => return self.da_extensao(nome, valor),
            nome if nome.starts_with("lives-app-") => {
                // O formato já foi conferido por `command_guard` com a política das lives (`validCommand`).
                if !command_guard::allowed("ui", &nome.into(), valor, false) {
                    return invalido(INVALIDO);
                }
                if nome == "lives-app-logout" {
                    // A resposta sai depois da janela do Windows (o `dialog.showMessageBoxSync` do app atual).
                    let espera = self.adiar();
                    self.pedir(Efeito::PerguntarSaidaLives { espera });
                    return Ok(Value::Null);
                }
                if matches!(nome, "lives-app-swap" | "lives-app-favorite") && self.lives.state()["logoutStatus"] == "clearing" {
                    return Ok(self.estado());
                }
                if nome == "lives-app-swap" {
                    let Some(modo) = valor.and_then(|v| v.as_str()).and_then(ModoTroca::de_nome) else { return invalido(INVALIDO) };
                    self.lives_ajustes.troca = modo;
                    self.lives_gravar_ajustes();
                    self.pedir(Efeito::Publicar);
                    return Ok(self.estado());
                }
                if nome == "lives-app-favorite" {
                    let Some(v) = valor else { return invalido(INVALIDO) };
                    let plataforma = v["platform"].as_str().unwrap_or("").to_string();
                    let canal = lives_policy::channel(&plataforma, &v["channel"]);
                    let Some(favorito) = v["favorite"].as_bool().filter(|_| !canal.is_empty()) else { return invalido(INVALIDO) };
                    let chave = format!("{plataforma}:{canal}");
                    if favorito {
                        self.lives_ajustes.favoritos.insert(chave);
                    } else {
                        self.lives_ajustes.favoritos.remove(&chave);
                    }
                    self.lives_gravar_ajustes();
                    self.lives_guardar_pontos();
                    self.lives_reconciliar(self.mundo.agora());
                    self.pedir(Efeito::Publicar);
                    return Ok(self.estado());
                }
                // Sem a página real não há como garantir que o botão achado é o grátis, e um engano gasta pontos.
                if valor.is_some_and(|v| [Acao::AutoBau, Acao::DailyKick].iter().any(|a| v[a.nome()] == true)) {
                    return invalido(NAO_DISPONIVEL);
                }
                // Decisão explícita de abrir: solta as que foram fechadas à mão. Fechar à mão guarda a
                // chave para as escolhas automáticas não a reabrirem sozinha.
                if nome == "lives-app-open" {
                    self.lives_ajustes.dispensadas.clear();
                } else if matches!(nome, "lives-app-close" | "lives-app-reload") {
                    if let Some(v) = valor {
                        let plataforma = v["platform"].as_str().unwrap_or("");
                        let canal = lives_policy::channel(plataforma, &v["channel"]);
                        if !canal.is_empty() {
                            let chave = format!("{plataforma}:{canal}");
                            if nome == "lives-app-close" {
                                if self.lives_chaves_ativas().contains(&chave) {
                                    self.lives_ajustes.dispensadas.insert(chave);
                                }
                            } else {
                                self.lives_ajustes.dispensadas.remove(&chave);
                            }
                        }
                    }
                }
                self.lives_guardar_pontos();
                self.com_runner(|runner, amb| {
                    let _ = runner.command(&nome, valor, amb);
                });
                self.lives_depois_do_comando(&nome);
            }
            _ => return invalido(INVALIDO),
        }
        self.pedir(Efeito::Publicar);
        Ok(self.estado())
    }

    /// Os cinco pedidos de opções do app. Cada um confere do mesmo jeito que o `src/main.js`.
    fn opcoes_do_app(&mut self, nome: &str, valor: Option<&Value>) -> Result<(), String> {
        let v = valor.unwrap_or(&Value::Null);
        match nome {
            "start-with-windows" => {
                if !v.is_boolean() {
                    return invalido("Valor inválido");
                }
                if !self.mundo.inicio_windows_suportado() {
                    return invalido("Disponível só no app instalado no Windows");
                }
                // Com as preferências ilegíveis, o valor em memória é o padrão, e não o que está no registro: qualquer
                // mudança, mesmo desfeita em seguida, apagaria um início que a pessoa tinha ligado.
                self.preferencias.pode_salvar()?;
                let (anterior, novo) = (sim(&self.config["startWithWindows"]), sim(v));
                if let Err(e) = self.mundo.definir_inicio_com_windows(novo) {
                    self.tentar_restaurar_inicio(anterior);
                    return Err(e);
                }
                if let Err(e) = self.mudar(|c| c["startWithWindows"] = novo.into()) {
                    self.tentar_restaurar_inicio(anterior);
                    return Err(e);
                }
            }
            "hidden-economy" => {
                if !command_guard::allowed("ui", &Value::String(nome.into()), valor, false) {
                    return invalido("Valor inválido.");
                }
                let novo = sim(v);
                self.mudar(|c| c["hiddenEconomy"] = novo.into())?;
                self.mudou_a_tela();
            }
            "keep-awake" => {
                if !v.is_boolean() {
                    return invalido("Valor inválido");
                }
                let novo = sim(v);
                self.mudar(|c| c["keepAwake"] = novo.into())?;
                self.pedir(Efeito::ManterAcordado(novo));
            }
            "tray-mode" => {
                if !v.is_boolean() {
                    return invalido("Valor inválido");
                }
                let novo = sim(v);
                self.mudar(|c| c["trayMode"] = novo.into())?;
                self.pedir(Efeito::Bandeja(novo));
            }
            "economy" => {
                if !v.is_boolean() {
                    return invalido("Valor inválido");
                }
                let (anterior, novo) = (sim(&self.config["economy"]), sim(v));
                self.mudar(|c| c["economy"] = novo.into())?;
                if anterior != novo {
                    self.anotar("info", "desempenho", "Modo econômico: a mudança vale ao reabrir o programa nesta versão.");
                }
                self.mudou_a_tela();
            }
            _ => return invalido(INVALIDO),
        }
        Ok(())
    }

    fn na_conta(&mut self, nome: &str, i: usize, v: &Value) -> Result<(), String> {
        match nome {
            "focus" => {
                let alvo = if self.selecionada == Some(i) { None } else { Some(i) };
                self.fechar_paineis();
                self.selecionar(alvo);
                if alvo.is_none() {
                    self.pedir(Efeito::FocarConta(i));
                }
            }
            "refresh" => self.recarregar(i, sim(&v["ignoreCache"])),
            "mute" => {
                let mudo = !sim(&self.config["muted"][i]);
                self.mudar(|c| c["muted"][i] = mudo.into())?;
                self.pedir(Efeito::Som { conta: i, mudo });
            }
            _ => {
                let Some(passo) = v["step"].as_f64().filter(|p| [0.0, -1.0, 1.0].contains(p)) else { return invalido("Zoom inválido") };
                let novo = if passo == 0.0 { 1.0 } else { ((self.zoom_de(i) + passo * 0.1) * 10.0 + 0.5).floor() / 10.0 };
                let novo = novo.clamp(0.5, 2.0);
                let qual = if self.selecionada.is_none() { "zoom" } else { "zoomFull" };
                self.mudar(|c| c[qual][i] = numero(novo))?;
                self.pedir(Efeito::Zoom { conta: i, fator: novo });
            }
        }
        Ok(())
    }

    /// Põe a conta na posição escolhida; quem estava lá vai para a posição antiga dela.
    fn trocar_lugar(&mut self, v: &Value) -> Result<(), String> {
        let posicao = v["position"].as_f64().filter(|p| p.fract() == 0.0 && *p >= 0.0 && *p < self.quantas() as f64);
        let (Some(i), Some(p)) = (conta(&v["id"]), posicao) else { return invalido("Posição inválida.") };
        if i >= self.quantas() {
            return invalido("Escolha o modo de 4 contas primeiro.");
        }
        let outra = self.ordem()[p as usize];
        if outra != i {
            let mut ordem: Vec<usize> = self.config["order"].as_array().into_iter().flatten().filter_map(conta).collect();
            for x in &mut ordem {
                *x = if *x == i { outra } else if *x == outra { i } else { *x };
            }
            self.mudar(|c| c["order"] = ordem.into())?;
            self.mudou_a_tela();
        }
        Ok(())
    }

    fn ligar(&mut self, i: usize, liga: bool, quantas: usize) -> Result<(), String> {
        if sim(&self.config["enabled"][i]) == liga && quantas == self.quantas() {
            return Ok(());
        }
        self.mudar(|c| {
            c["enabled"][i] = liga.into();
            c["accountCount"] = quantas.into();
        })?;
        if self.contas[i].aberta != liga || self.contas[i].sem_protecao {
            self.fichas += 1;
            self.contas[i] = Conta { aberta: liga, situacao: if liga { CARREGANDO } else { "Desativada" }.into(), abertura: self.fichas, ..Conta::default() };
            if liga {
                self.conta_pronta(i);
            } else {
                self.pedir(Efeito::Fechar(i));
                self.acertar_conta(i, None, false); // Conta desligada não fica com extensão rodando por trás.
            }
            self.esquecer_avisos(i);
        }
        if !liga && self.selecionada == Some(i) {
            self.selecionar(None);
        }
        self.mudou_a_tela();
        Ok(())
    }

    fn objetivo(&mut self, nome: &str, v: &Value) -> Result<(), String> {
        let id_ok = v["id"].as_str().is_some_and(|s| (1..=40).contains(&s.len()) && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-'));
        let ok = match nome {
            "objective-add" => v["text"].is_string() && v["period"].is_string(),
            "objective-toggle" => id_ok && v["done"].is_boolean(),
            _ => id_ok,
        };
        if !v.is_object() || !ok {
            return invalido("Opção inválida.");
        }
        let agora = self.mundo.agora() as i64;
        let atuais = self.config["objectives"]["tasks"].clone();
        let novas = match nome {
            "objective-add" => {
                let id = self.mundo.sorteio(16);
                objectives::add_task(&atuais, v, &mut || id.clone())?
            }
            "objective-toggle" => objectives::toggle_task(&atuais, &v["id"], sim(&v["done"]), agora)?,
            _ => objectives::remove_task(&atuais, &v["id"])?,
        };
        self.mudar(|c| c["objectives"]["tasks"] = novas.into())
    }

    /// Resultado de [`Efeito::CopiarTexto`]: a tela só diz "copiado" se o Windows aceitou.
    pub fn texto_copiado(&mut self, espera: u64, r: Result<(), String>) {
        let qual = if self.copia_de_memoria == Some(espera) { "de memória" } else { "de problema" };
        if let Err(e) = &r {
            self.anotar("aviso", "janela", &format!("O relatório {qual} não foi copiado ({e})"));
        }
        let texto = "Não foi possível copiar o relatório para a área de transferência. Tente de novo.";
        self.responder(espera, r.map_err(|_| texto.into()));
    }

    /// O que o relatório de problema usa (`problemReport()` de `src/main.js`), sem nomes, nicks nem pastas. As linhas do
    /// registro entram inteiras, e `problema::texto_de` só tira delas o que está na lista de permissão.
    fn texto_do_problema(&self) -> String {
        let agora = self.mundo.agora();
        let contas: Vec<Value> = (0..CONTAS)
            .map(|i| {
                let c = &self.contas[i];
                let tela = self.jogo(i);
                let jogo = if tela.is_null() {
                    Value::Null
                } else {
                    json!({ "problem": tela["problem"], "slow": tela["slow"], "place": tela["place"] })
                };
                let taxas = if tela["summary"].is_object() {
                    json!([tela["summary"]["xpH"], tela["summary"]["goldH"]])
                } else {
                    Value::Null
                };
                json!({
                    "number": i + 1,
                    "inMode": i < self.quantas(),
                    "on": c.aberta,
                    "pageProblem": c.saude.estado().problem,
                    "game": jogo,
                    "readMs": c.leitura.idade_da_leitura(agora),
                    "rates": taxas,
                    // A visibilidade por conta chega com a etapa da bandeja; até lá, desconhecida.
                    "visible": Value::Null,
                })
            })
            .collect();
        let (largura, altura) = self.tamanho;
        let arquitetura = match std::env::consts::ARCH {
            "x86_64" => "x64",
            "aarch64" => "arm64",
            "x86" => "ia32",
            "arm" => "arm",
            outro => outro,
        };
        let dados = json!({
            "app": { "version": self.versao, "electron": Value::Null },
            "os": { "platform": "win32", "release": "", "arch": arquitetura },
            "memory": { "total": self.ram_total },
            "accountCount": self.quantas(),
            "accounts": contas,
            "performance": { "light": sim(&self.config["lightMode"]), "economy": sim(&self.config["economy"]), "view": self.config["viewMode"] },
            "window": {
                "width": if largura > 0.0 { numero(largura) } else { Value::Null },
                "height": if altura > 0.0 { numero(altura) } else { Value::Null },
                "maximized": sim(&self.config["window"]["maximized"]),
            },
            "log": self.registro.read(None),
        });
        problema::texto_de(&dados, agora, self.mundo.fuso())
    }
}

// ---- Lives no app (etapa 6) ----

/// O mesmo prazo do script na janela: depois dele a página já foi dada como travada.
const PRAZO_DO_SALDO_MS: f64 = lives::lives_view::PRAZO_SCRIPT_MS as f64;

/// O núcleo fazendo o papel da janela do app atual para o [`LivesRunner`]: as janelas saem como
/// [`Efeito`], as respostas voltam pelos métodos `lives_*` do núcleo, e a memória vem da medição
/// que o app já faz do navegador. Quando ler o saldo, e quando parar, é decisão do runner.
struct HospedeiroLives<'a> {
    mundo: &'a mut dyn Mundo,
    registro: &'a mut Registro<Disco>,
    efeitos: &'a mut Vec<Efeito>,
    contas: &'a [Conta; CONTAS],
    quantas: usize,
    prontas: &'a mut Vec<Janela>,
    pids: &'a HashMap<Janela, u32>,
    metricas: &'a [(u32, Option<f64>)],
    livre: Option<f64>,
    total: Option<f64>,
    relogio: &'a mut bool,
    travado: bool,
    ajustes: &'a AjustesLives,
}

impl AmbienteMemoria for HospedeiroLives<'_> {
    fn memoria_do_sistema(&mut self) -> Result<(f64, f64), Lancou> {
        match (self.total, self.livre) {
            (Some(total), Some(livre)) => Ok((total, livre)),
            _ => Err(Lancou),
        }
    }

    fn metricas(&mut self) -> Result<Vec<Metrica>, Lancou> {
        Ok(self.metricas.iter().map(|(pid, mb)| Metrica { pid: f64::from(*pid), mb: *mb }).collect())
    }

    fn pid(&mut self, janela: Janela) -> Result<Option<f64>, Lancou> {
        Ok(self.pids.get(&janela).map(|pid| f64::from(*pid)))
    }

    fn recarregar(&mut self, janela: Janela) -> Result<bool, Lancou> {
        if !self.prontas.contains(&janela) {
            return Ok(false); // A página não está pronta: o app atual também recusa e não conta carência.
        }
        self.efeitos.push(Efeito::RecarregarLive(janela));
        Ok(true)
    }

    fn avisar(&mut self, mensagem: &str) -> Result<(), Lancou> {
        let carimbo = local_stamp(self.mundo.agora(), self.mundo.fuso());
        self.registro.warn(Some(&carimbo), "lives", &Js::Str(mensagem.into()));
        Ok(())
    }
}

impl Ambiente for HospedeiroLives<'_> {
    fn agora(&mut self) -> f64 {
        self.mundo.agora()
    }

    /// As oficiais ao vivo, segundo o jogo de cada conta em uso (`official()` do app atual).
    fn oficiais(&mut self) -> Vec<Value> {
        let agora = self.mundo.agora();
        let mut linhas = Vec::new();
        for c in self.contas.iter().take(self.quantas).filter(|c| c.aberta) {
            if let Value::Array(mut parte) = c.leitura.lives_do_app(agora) {
                linhas.append(&mut parte);
            }
        }
        linhas
    }

    fn abrir(&mut self, ficha: Ficha, alvo: &Value, quality160: bool, opcoes: Option<&Value>) -> Abertura {
        let falha = || Abertura { fechamentos: Vec::new(), janela: Err(Lancou) };
        let entrada = !alvo.get("channel").is_some_and(|c| c.as_str().is_some_and(|s| !s.is_empty()));
        let url = if entrada {
            match alvo.get("platform").and_then(Value::as_str) {
                Some("kick") => "https://kick.com/".to_string(),
                _ => "https://www.twitch.tv/login".to_string(),
            }
        } else {
            match regras::lives_policy::watch_url(alvo) {
                Ok(u) => u,
                Err(_) => return falha(),
            }
        };
        // O `throw` do app atual quando o destino não vale: o runner transforma em erro na tela.
        if !regras::lives_policy::allowed_page(alvo, &Value::String(url.clone())).unwrap_or(false) {
            return falha();
        }
        // Com as alavancas de memória, a live escondida abre no mínimo (160p, sem imagens, sem chat); a entrada fica como está.
        let (quality160, opcoes) = memoria::opcoes_das_lives(self.mundo.economia_de_ram(), quality160, opcoes);
        self.efeitos.push(Efeito::AbrirLive { ficha, alvo: alvo.clone(), url, entrada, quality160, opcoes });
        Abertura { fechamentos: Vec::new(), janela: Ok(ficha) }
    }

    fn destruir(&mut self, janela: Janela) {
        self.prontas.retain(|j| *j != janela);
        self.efeitos.push(Efeito::FecharLive(janela));
    }

    fn opcoes(&mut self, janela: Janela, config: &Value) {
        // Só lives recebem opções (o runner não chama isto para a entrada): o mesmo mínimo de quando a janela abriu.
        let (_, config) = memoria::opcoes_das_lives(self.mundo.economia_de_ram(), false, Some(config));
        self.efeitos.push(Efeito::OpcoesLive { janela, config: config.unwrap_or_default() });
    }

    fn pronta(&mut self, janela: Janela) -> bool {
        self.prontas.contains(&janela)
    }

    fn ler(&mut self, janela: Janela, pedido: u64) -> Result<(), Lancou> {
        self.efeitos.push(Efeito::LerLive { janela, pedido });
        Ok(())
    }

    /// Só o saldo: o baú e o Daily são recusados já no pedido da tela, e esta é a segunda barreira. A outra é a senha: travado,
    /// aqui já não há live aberta.
    fn recompensa(&mut self, janela: Janela, acao: Acao, _follow: bool, pedido: u64) -> Result<(), Lancou> {
        if self.travado || acao != Acao::MostrarPontos {
            return Err(Lancou);
        }
        let ate = self.mundo.agora() + PRAZO_DO_SALDO_MS;
        self.efeitos.push(Efeito::SaldoLive { janela, pedido, ate });
        Ok(())
    }

    fn ligar_relogio(&mut self) {
        *self.relogio = true;
    }

    fn desligar_relogio(&mut self) {
        *self.relogio = false;
    }

    fn registrar(&mut self, mensagem: &str) {
        let carimbo = local_stamp(self.mundo.agora(), self.mundo.fuso());
        self.registro.error(Some(&carimbo), "lives", &Js::Str(mensagem.into()));
    }

    /// Travado, nada publica: as janelas já fecharam no bloqueio.
    fn mudou(&mut self, _runner: &LivesRunner) {
        if !self.travado {
            self.efeitos.push(Efeito::Publicar);
        }
    }

    /// A ordem do app em Rust: seguidas primeiro (saldo conhecido, depois audiência), depois as demais.
    fn escolher(&mut self, config: &Value, linhas: &[Value], ativos: &[Value]) -> Vec<Value> {
        lives_troca::selecionar(config, linhas, ativos, &self.ajustes.favoritos, &self.ajustes.seguindo, &self.ajustes.pontos)
    }

    /// A confirmação da pessoa já chegou por [`Nucleo::confirmou_saida_lives`].
    fn confirmar_saida(&mut self) -> bool {
        true
    }

    fn limpar(&mut self) -> Result<(), Lancou> {
        self.efeitos.push(Efeito::LimparLives);
        Ok(())
    }
}

impl Nucleo {
    /// O papel da janela, com os campos do núcleo separados por parte (o runner fica fora, em `take`).
    fn hospedeiro_lives(&mut self) -> HospedeiroLives<'_> {
        let (quantas, travado, total, livre) = (self.quantas(), self.bloqueado(), self.ram_total, self.lives_livre);
        HospedeiroLives {
            mundo: &mut *self.mundo,
            registro: &mut self.registro,
            efeitos: &mut self.efeitos,
            contas: &self.contas,
            quantas,
            prontas: &mut self.lives_prontas,
            pids: &self.lives_pids,
            metricas: &self.lives_metricas,
            livre,
            total,
            relogio: &mut self.lives_relogio,
            travado,
            ajustes: &self.lives_ajustes,
        }
    }

    fn com_runner(&mut self, f: impl FnOnce(&mut LivesRunner, &mut HospedeiroLives<'_>)) {
        let mut runner = std::mem::take(&mut self.lives);
        let mut amb = self.hospedeiro_lives();
        f(&mut runner, &mut amb);
        self.lives = runner;
    }

    /// Fechar tudo: as lives, a janela de entrada e o relógio. É o `enterLock` e o `before-quit` do app atual.
    pub(crate) fn parar_lives(&mut self) {
        self.com_runner(|runner, amb| runner.stop(amb));
        self.lives_relogio = false;
        self.lives_ultimo_tick = None;
        self.lives_prontas.clear();
        self.lives_ajustes.parar();
    }

    /// Um tick do relógio das lives: a cada 5 s, na batida do app.
    fn lives_tick(&mut self) {
        let antes = self.lives_chaves_ativas();
        self.com_runner(|runner, amb| runner.tick(amb));
        let agora = self.mundo.agora();
        self.lives_guardar_pontos();
        // Sumir da lista sem leitura válida da plataforma (reconexão, quadros parados) não é queda.
        let lidas = self.lives_lidas();
        let depois = self.lives_chaves_ativas();
        for chave in antes.iter().filter(|k| !depois.contains(k) && lidas.contains(plataforma_da_chave(k))) {
            self.lives_marcar_queda(chave, agora);
        }
        self.lives_reconciliar(agora);
    }

    /// Há motivo para o relógio das lives bater: uma janela aberta ou uma vaga que a pessoa quer
    /// preenchida (por exemplo, a última live caiu e o app continua procurando candidata).
    fn lives_buscando(&self) -> bool {
        self.lives_relogio || self.lives_ajustes.alvo.values().any(|n| *n > 0)
    }

    /// A janela confirmou: a live está pronta (página certa e qualidade aplicada).
    pub fn lives_pronta(&mut self, janela: Janela) {
        if self.lives_prontas.contains(&janela) {
            return;
        }
        self.lives_prontas.push(janela);
        // A leitura automática do botão Seguir e da lista lateral foi removida: sem o HTML real não
        // há sinal seguro de que o que a página mostra pertence àquele canal. Só favorito manual.
    }

    /// Resposta da leitura do botão Seguir e da lista lateral; None é a página que não respondeu.
    pub fn lives_seguiu(&mut self, pedido: u64, resposta: Option<Value>) {
        let Some(chave) = self.lives_ajustes.seguidas.remove(&pedido) else { return };
        if self.lives_ajustes.seguindo_visto.get(&chave).is_some_and(|ultimo| *ultimo > pedido) {
            return;
        }
        self.lives_ajustes.seguindo_visto.insert(chave.clone(), pedido);
        // Só o botão do próprio canal; a lista lateral nunca é prova de seguida. Na dúvida,
        // "desconhecido" — que nunca é tratado como "não segue".
        let estado = match resposta.as_ref().filter(|v| v.is_object()).and_then(|v| v["button"].as_str()) {
            Some("seguindo") => Seguindo::Sim,
            Some("nao") => Seguindo::Nao,
            _ => Seguindo::Desconhecido,
        };
        self.lives_ajustes.seguindo.insert(chave, estado);
        self.lives_reconciliar(self.mundo.agora());
        self.pedir(Efeito::Publicar);
    }

    /// Resposta da leitura do player; None é a página que não respondeu.
    pub fn lives_leu(&mut self, pedido: u64, resposta: Option<String>) {
        let v = resposta.map(Value::String);
        self.com_runner(|runner, amb| runner.leitura_chegou(pedido, v.as_ref(), amb));
    }

    /// Resposta da leitura do saldo; None é a página que não respondeu.
    pub fn lives_premiou(&mut self, pedido: u64, resposta: Option<Value>) {
        self.com_runner(|runner, amb| runner.recompensa_chegou(pedido, resposta.as_ref(), amb));
        self.lives_guardar_pontos();
    }

    /// A janela de uma live fechou sozinha (ou não abriu): o runner decide o aviso e a reabertura.
    pub fn lives_fechou(&mut self, ficha: Ficha, f: Fechamento) {
        let antes = self.lives_chaves_ativas();
        let agora = self.mundo.agora();
        self.lives_prontas.retain(|j| *j != ficha);
        self.com_runner(|runner, amb| runner.janela_fechou(ficha, f, amb));
        self.lives_guardar_pontos();
        if f.failed || f.ready {
            let depois = self.lives_chaves_ativas();
            for chave in antes.iter().filter(|k| !depois.contains(k)) {
                self.lives_marcar_queda(chave, agora);
            }
        }
        self.lives_reconciliar(agora);
    }

    /// A pessoa clicou num botão de notificação. Só aceita as ações do próprio app.
    pub fn notificacao_acao(&mut self, argumento: &str) {
        let Some(AcaoNotificacao::TrocarLive { plataforma, proposta }) = AcaoNotificacao::de_argumento(argumento) else { return };
        if self.bloqueado() {
            return;
        }
        self.lives_guardar_pontos();
        let estado = self.lives.state();
        if estado["enabled"] != true {
            return;
        }
        let agora = self.mundo.agora();
        self.lives_trocar_agora(&plataforma, proposta, &estado, agora);
        self.pedir(Efeito::Publicar);
    }

    /// Fim da limpeza dos dados de login das Lives.
    pub fn lives_limpo(&mut self, limpou: bool) {
        self.com_runner(|runner, amb| runner.saida_concluida(limpou, amb));
        if let Some(espera) = self.lives_saida_espera.take() {
            self.responder(espera, Ok(()));
        }
    }

    /// A pessoa respondeu à janela de sair da Twitch e da Kick.
    pub fn confirmou_saida_lives(&mut self, espera: u64, sair: bool) {
        if sair && !self.bloqueado() {
            self.com_runner(|runner, amb| runner.logout(amb));
            // Saiu de vez? Então a tela espera o fim da limpeza. Recusado ou já saindo: responde agora.
            if self.efeitos.iter().any(|e| matches!(e, Efeito::LimparLives)) {
                self.lives_saida_espera = Some(espera);
                self.lives_ajustes.sair_das_plataformas();
            } else {
                self.responder(espera, Ok(()));
            }
            return;
        }
        self.responder(espera, Ok(()));
    }

    /// O estado que a tela recebe: o do runner mais o que é do app em Rust (favoritos, leitura, modo).
    pub(crate) fn lives_estado(&self) -> Value {
        let mut s = self.lives.state();
        s["swap"] = json!(self.lives_ajustes.troca.nome());
        s["favorites"] = json!(self.lives_ajustes.favoritos.iter().cloned().collect::<Vec<_>>());
        if let Some(lista) = s["lives"].as_array_mut() {
            for live in lista.iter_mut() {
                let chave = lives_policy::key(live);
                let favorito = self.lives_ajustes.favoritos.contains(&chave);
                let lido = self.lives_ajustes.seguindo.get(&chave).copied().unwrap_or_default();
                live["favorito"] = json!(favorito);
                live["seguindo"] = json!(lido.nome());
                live["seguido"] = json!(self.lives_ajustes.seguido(&chave));
            }
        }
        s
    }

    fn lives_marcar_queda(&mut self, chave: &str, agora: f64) {
        self.lives_ajustes.recentes.insert(chave.to_string(), agora);
        if let Some((p, c)) = chave.split_once(':') {
            self.lives_ajustes.ultima_queda.insert(p.to_string(), c.to_string());
        }
    }

    fn lives_chaves_ativas(&self) -> Vec<String> {
        self.lives.state()["lives"].as_array().map(|l| l.iter().map(lives_policy::key).collect()).unwrap_or_default()
    }

    fn lives_guardar_pontos(&mut self) {
        let estado = self.lives.state();
        let Some(lista) = estado["lives"].as_array() else { return };
        for live in lista {
            let Some(pontos) = live["pontos"].as_i64().filter(|p| *p >= 0) else { continue };
            self.lives_ajustes.pontos.insert(lives_policy::key(live), pontos);
        }
    }

    /// Guarda só o modo de troca e os favoritos (nomes de canais) ao lado das preferências. Falha de
    /// disco não desfaz a escolha em memória nem atrapalha o resto; fica no registro.
    fn lives_gravar_ajustes(&mut self) {
        if self.preferencias.suspensas() {
            return;
        }
        let pasta = self.preferencias.pasta().to_path_buf();
        let destino = pasta.join(crate::lives_app::ARQUIVO).to_string_lossy().into_owned();
        let sorteio = self.mundo.sorteio(6);
        let temporario = temporary_path(&destino, std::process::id(), &sorteio);
        let texto = crate::lives_app::texto_guardado(&self.lives_ajustes);
        let mut disco = Disco;
        let r = if let Err(e) = std::fs::create_dir_all(&pasta) {
            Err(crate::disco::codigo(&e))
        } else {
            preferencias::gravacao::write_restricted(&mut disco, &destino, &temporario, texto.as_bytes())
                .map_err(|e| e.codigo.unwrap_or_default())
        };
        if let Err(e) = r {
            self.anotar("aviso", "lives", &format!("Não foi possível guardar favoritos e modo de troca das Lives ({e})."));
        }
    }

    fn lives_oficiais(&mut self) -> Vec<Value> {
        let mut linhas = Vec::new();
        self.com_runner(|_, amb| linhas = amb.oficiais());
        linhas
    }

    fn lives_contagem(estado: &Value) -> BTreeMap<String, usize> {
        let mut contagem = BTreeMap::new();
        if let Some(lista) = estado["lives"].as_array() {
            for live in lista {
                *contagem.entry(live["platform"].as_str().unwrap_or("").to_string()).or_insert(0) += 1;
            }
        }
        contagem
    }

    /// Depois de um pedido das lives: o que a pessoa abriu ou fechou vira o alvo; desligado, tudo para.
    fn lives_depois_do_comando(&mut self, nome: &str) {
        self.lives_guardar_pontos();
        let estado = self.lives.state();
        if estado["enabled"] != true {
            self.lives_ajustes.alvo.clear();
            self.lives_ajustes.proposta.clear();
            self.lives_ajustes.recentes.clear();
            self.lives_ajustes.ultima_troca.clear();
            self.lives_ajustes.dispensadas.clear();
            return;
        }
        if matches!(nome, "lives-app-config" | "lives-app-open" | "lives-app-close" | "lives-app-reload") {
            self.lives_ajustes.alvo = Self::lives_contagem(&estado);
            self.lives_ajustes.proposta.clear();
            self.lives_ajustes.ultima_queda.clear();
        }
    }

    fn lives_expirar_recentes(&mut self, agora: f64) {
        self.lives_ajustes.recentes.retain(|_, t| agora < *t || agora - *t < TROCA_MS);
    }

    fn lives_ativos_para(plataforma: &str, ativos: &[Value], linhas: &[Value]) -> Vec<Value> {
        ativos
            .iter()
            .filter(|l| l["platform"].as_str() == Some(plataforma))
            .map(|l| {
                let chave = lives_policy::key(l);
                let vistas = linhas.iter().find(|r| lives_policy::key(r) == chave).and_then(|r| r["viewers"].as_f64()).unwrap_or(0.0);
                json!({ "platform": plataforma, "channel": l["channel"], "viewers": vistas })
            })
            .collect()
    }

    fn lives_abrir(&mut self, live: &Value) {
        let alvo = json!({ "platform": live["platform"], "channel": live["channel"] });
        self.com_runner(|runner, amb| {
            runner.limpar_erro();
            runner.iniciar_live(&alvo, amb);
        });
    }

    /// Fecha a live que cede lugar e abre a nova; registra a troca que conta para o limite de 10 min.
    fn lives_trocar(&mut self, plataforma: &str, saindo: &Value, entrando: &Value, agora: f64) -> bool {
        let chave = lives_policy::key(saindo);
        let mut fechou = false;
        self.com_runner(|runner, amb| {
            fechou = runner.fechar_chave(&chave, amb);
        });
        if !fechou {
            return false;
        }
        self.lives_abrir(entrando);
        self.lives_ajustes.ultima_troca.insert(plataforma.to_string(), agora);
        self.lives_ajustes.proposta.remove(plataforma);
        true
    }

    /// Confere a regra de [`Proposta`] em cada plataforma com leitura válida: vaga aberta por
    /// queda/falha e não seguida que cede a uma seguida.
    fn lives_reconciliar(&mut self, agora: f64) {
        self.lives_guardar_pontos();
        let estado = self.lives.state();
        if estado["enabled"] != true {
            return;
        }
        let linhas = self.lives_oficiais();
        let lidas = self.lives_lidas();
        // Dispensada só sai por encerramento comprovado: leitura válida da plataforma sem o canal no ar.
        // Falta de leitura (reconexão, quadros parados) não é a live ter acabado.
        let presentes: BTreeSet<String> = linhas.iter().map(lives_policy::key).collect();
        self.lives_ajustes.dispensadas.retain(|k| presentes.contains(k) || !lidas.contains(plataforma_da_chave(k)));
        let ativos: Vec<Value> = estado["lives"].as_array().cloned().unwrap_or_default();
        for plataforma in ["twitch", "kick"].into_iter().filter(|p| lidas.contains(p)) {
            self.lives_reconciliar_plataforma(plataforma, &estado, &linhas, &ativos, agora);
        }
    }

    /// As plataformas com lista de oficiais válida em alguma conta aberta (a mesma fonte de `oficiais`).
    fn lives_lidas(&mut self) -> BTreeSet<&'static str> {
        let agora = self.mundo.agora();
        let quantas = self.quantas();
        self.contas.iter().take(quantas).filter(|c| c.aberta).flat_map(|c| c.leitura.lives_lidas(agora)).collect()
    }

    /// Fora das escolhas automáticas: as que caíram há pouco e as fechadas à mão.
    fn lives_excluidas(&self) -> BTreeSet<String> {
        self.lives_ajustes.recentes.keys().chain(self.lives_ajustes.dispensadas.iter()).cloned().collect()
    }

    /// O que a plataforma pede agora. `None`: nada (sem alvo, ou sem vaga e sem troca por seguida
    /// permitida). `Some((None, c))`: vaga aberta, com a melhor candidata `c` se houver.
    /// `Some((Some(sai), Some(c)))`: a não seguida `sai` cede à seguida `c`.
    fn lives_situacao(&mut self, plataforma: &str, estado: &Value, linhas: &[Value], ativos_todos: &[Value], agora: f64) -> Option<(Option<Value>, Option<Value>)> {
        self.lives_expirar_recentes(agora);
        let config = lives_policy::normalize_config(estado);
        let teto = if plataforma == "twitch" { config["maxTwitch"].as_i64().unwrap_or(0) } else { config["maxKick"].as_i64().unwrap_or(0) } as usize;
        let alvo = self.lives_ajustes.alvo.get(plataforma).copied().unwrap_or(0).min(teto);
        if alvo == 0 {
            return None;
        }
        let ativos = Self::lives_ativos_para(plataforma, ativos_todos, linhas);
        let ativos_chaves: BTreeSet<String> = ativos_todos.iter().map(lives_policy::key).collect();
        let excluir = self.lives_excluidas();
        let a = &self.lives_ajustes;
        if ativos.len() < alvo {
            return Some((None, lives_troca::melhor_livre(linhas, plataforma, &ativos_chaves, &excluir, &a.favoritos, &a.seguindo, &a.pontos)));
        }
        // Sem vaga: só uma NÃO seguida cede a uma seguida que entrou; uma seguida funcionando não é trocada.
        let pior = lives_troca::pior_nao_seguido(&ativos, plataforma, &a.favoritos, &a.seguindo)?;
        let candidata = lives_troca::melhor_seguido_livre(linhas, plataforma, &ativos_chaves, &excluir, &a.favoritos, &a.seguindo, &a.pontos)?;
        let permitido = a.ultima_troca.get(plataforma).is_none_or(|t| agora >= *t && agora - *t >= TROCA_MS);
        permitido.then_some((Some(pior), Some(candidata)))
    }

    /// A candidata `chave` ainda serve: no ar segundo o jogo, fechada, fora das excluídas e, na troca
    /// por seguida, seguida.
    fn lives_candidata_valida(&self, plataforma: &str, chave: &str, seguida: bool, linhas: &[Value], ativos_todos: &[Value]) -> bool {
        plataforma_da_chave(chave) == plataforma
            && linhas.iter().any(|l| lives_policy::key(l) == chave)
            && !ativos_todos.iter().any(|l| lives_policy::key(l) == chave)
            && !self.lives_excluidas().contains(chave)
            && (!seguida || self.lives_ajustes.seguido(chave))
    }

    fn lives_reconciliar_plataforma(&mut self, plataforma: &str, estado: &Value, linhas: &[Value], ativos_todos: &[Value], agora: f64) {
        let Some((saindo, candidata)) = self.lives_situacao(plataforma, estado, linhas, ativos_todos, agora) else {
            // Vaga preenchida (ou nada a trocar): a proposta acabou.
            self.lives_ajustes.proposta.remove(plataforma);
            return;
        };
        let nome = if plataforma == "twitch" { "Twitch" } else { "Kick" };
        if let (ModoTroca::Auto, Some(c)) = (self.lives_ajustes.troca, &candidata) {
            let entra = c["channel"].as_str().unwrap_or("").to_string();
            match &saindo {
                None => {
                    let qual = self.lives_qual_caiu(plataforma);
                    self.lives_abrir(c);
                    self.lives_ajustes.proposta.remove(plataforma);
                    self.lives_ajustes.ultima_queda.remove(plataforma);
                    self.avisar_troca_lives(&format!("Live {nome}: {qual}. Abri {entra}."), None);
                }
                Some(s) => {
                    let sai = s["channel"].as_str().unwrap_or("").to_string();
                    if self.lives_trocar(plataforma, s, c, agora) {
                        self.avisar_troca_lives(&format!("Live {nome}: {entra} (seguida) entrou no ar. Troquei {sai} por {entra}."), None);
                    }
                }
            }
            return;
        }
        // "Só avisar", ou nenhuma candidata: uma proposta por vaga, cada candidata avisada uma vez.
        let saindo_chave = saindo.as_ref().map(lives_policy::key);
        let mut p = self.lives_ajustes.proposta.remove(plataforma).unwrap_or_default();
        if p.saindo.is_some() != saindo_chave.is_some() {
            p = Proposta::default(); // Outra situação (vaga x troca por seguida): outra proposta.
        }
        let vigente = p.saindo == saindo_chave && p.entrando.as_ref().is_some_and(|c| self.lives_candidata_valida(plataforma, c, p.saindo.is_some(), linhas, ativos_todos));
        if vigente {
            self.lives_ajustes.proposta.insert(plataforma.to_string(), p);
            return;
        }
        p.saindo = saindo_chave;
        p.entrando = candidata.as_ref().map(lives_policy::key);
        let marca = p.entrando.clone().unwrap_or_default();
        let novo = !p.avisadas.contains_key(&marca);
        if novo {
            self.lives_ajustes.propostas += 1;
            p.avisadas.insert(marca, self.lives_ajustes.propostas);
        }
        let numero = p.numero();
        self.lives_ajustes.proposta.insert(plataforma.to_string(), p);
        if !novo {
            return; // Já avisada nesta vaga: o botão daquele aviso volta a valer, sem aviso novo.
        }
        let acao = numero.map(|proposta| AcaoNotificacao::TrocarLive { plataforma: plataforma.to_string(), proposta });
        let canal = |v: &Option<Value>| v.as_ref().and_then(|x| x["channel"].as_str()).unwrap_or("").to_string();
        let texto = match (&saindo, &candidata) {
            (_, None) => format!("Live {nome}: {}. Nenhuma outra live disponível agora; continuo procurando.", self.lives_qual_caiu(plataforma)),
            (None, Some(_)) => format!("Live {nome}: {}. Próxima: {}. Clique em Trocar para abrir.", self.lives_qual_caiu(plataforma), canal(&candidata)),
            (Some(_), Some(_)) => format!("Live {nome}: {entra} (seguida) entrou no ar. Trocar {sai} por {entra}?", entra = canal(&candidata), sai = canal(&saindo)),
        };
        self.avisar_troca_lives(&texto, acao);
    }

    fn lives_qual_caiu(&self, plataforma: &str) -> String {
        match self.lives_ajustes.ultima_queda.get(plataforma) {
            Some(c) => format!("a live {c} caiu ou encerrou"),
            None => "a live anterior caiu ou encerrou".to_string(),
        }
    }

    /// O botão "Trocar" de um aviso: faz a proposta daquele aviso, mesmo no modo "só avisar", se ela
    /// ainda for a vigente e ainda valer agora. Aviso antigo, de outra proposta, não faz nada.
    fn lives_trocar_agora(&mut self, plataforma: &str, numero: u64, estado: &Value, agora: f64) {
        let Some(p) = self.lives_ajustes.proposta.get(plataforma).cloned() else { return };
        let Some(entrando) = p.entrando.clone().filter(|_| p.numero() == Some(numero)) else { return };
        if !self.lives_lidas().contains(plataforma) {
            return;
        }
        let linhas = self.lives_oficiais();
        let ativos: Vec<Value> = estado["lives"].as_array().cloned().unwrap_or_default();
        let Some((saindo, _)) = self.lives_situacao(plataforma, estado, &linhas, &ativos, agora) else { return };
        if saindo.as_ref().map(lives_policy::key) != p.saindo || !self.lives_candidata_valida(plataforma, &entrando, p.saindo.is_some(), &linhas, &ativos) {
            return;
        }
        let Some(live) = linhas.iter().find(|l| lives_policy::key(l) == entrando).cloned() else { return };
        match saindo {
            None => {
                self.lives_abrir(&live);
                self.lives_ajustes.proposta.remove(plataforma);
                self.lives_ajustes.ultima_queda.remove(plataforma);
            }
            Some(s) => {
                self.lives_trocar(plataforma, &s, &live, agora);
            }
        }
    }
}

/// `twitch` de `twitch:canal`.
fn plataforma_da_chave(chave: &str) -> &str {
    chave.split_once(':').map_or("", |(p, _)| p)
}
