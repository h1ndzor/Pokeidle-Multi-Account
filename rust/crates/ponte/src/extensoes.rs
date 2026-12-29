//! A extensão /hunt for PokeIdle nas contas do jogo (`createRotomSniper` de `src/rotom-sniper.js`, só com a /hunt): importar,
//! ligar por conta, desligar e remover. A conferência e a troca de arquivos são de `suporte`. É código de outro autor rodando
//! aqui dentro, e só para CONSULTA (os Termos do jogo, revisão de 28/12/2026, permitem consultar dados citando a /hunt), então:
//!
//! - só a /hunt entra. O Rotom Sniper continua recusado (compra sozinho): o pedido dele é proibido no catálogo, a pasta dele não
//!   passa pelo nome nem pelo ID, e a cópia que uma versão antiga tenha deixado na pasta do app é apagada antes de o navegador
//!   nascer. O app não lê nada da /hunt e não decide nada pelo que ela mostra; não há atualização sozinha;
//! - nada vem ligado: a pessoa importa e depois liga, conta por conta. Ligar que dá erro não fica salvo. Uma cópia recusada
//!   volta desligada em todas, e importar de novo não a religa;
//! - o navegador das CONTAS só nasce com suporte a extensões se, ao abrir o app, a /hunt estava importada e passou na
//!   conferência ([`Extensoes::abrir`]). Sem isso, nenhuma extensão roda, nem a que ficou no perfil; depois de importar pela
//!   primeira vez é preciso fechar e abrir o app. As telas do app e as lives ficam sempre em navegadores sem extensões;
//! - o jogo só abre depois de o navegador confirmar o que está ligado no perfil, e só se diz "removida" com todos confirmados;
//! - o app guarda a impressão digital (SHA-256) do que foi importado e a confere antes de CADA carga, inclusive antes de o
//!   navegador nascer, porque ele carrega sozinho o que ficou instalado no perfil. O que não bate não carrega;
//! - uma versão que alcance as páginas de login, ou o computador, ou peça permissões que passam por cima das proteções, é
//!   recusada.
//!
//! A impressão detecta troca e estrago. Não prova quem fez a extensão, nem segura quem já controla a pasta do usuário. A /hunt
//! roda dentro da página do jogo, onde também se faz login, e manda medições de caça a um servidor do autor dela.
use crate::bloqueio::BLOQUEADO;
use crate::disco::Disco as Gravador;
use crate::js::{conta, para_valor, sim};
use crate::nucleo::{Efeito, Nucleo, CONTAS};
use preferencias::gravacao::{temporary_path, write_restricted};
use registro::js::Js;
use regras::url_policy::PROVEDORES_DE_LOGIN;
use remoto::cripto::CriptoReal;
use remoto::mobile_auth::Cripto;
use serde_json::{json, Value};
use std::fs::{self, File, OpenOptions};
use std::io::{ErrorKind, Read};
use std::path::{Path, PathBuf};
use std::time::Duration;
use suporte::caminho::Estilo;
use suporte::extension_check::{self as guarda, Disco, Estado, FalhaDisco, Tipo};
use suporte::rotom_sniper::{self as copia, Alvo, DiscoEscrita, Preparada};

const ESTILO: Estilo = Estilo::NATIVO;
/// Dentro da pasta do app. Nunca muda: o ID de uma extensão sem chave sai do caminho, e os dados dela ficam nesse ID.
pub const PASTA: &str = "extensoes";
const MIB: u64 = 1024 * 1024;

/// O navegador das contas nasceu sem suporte a extensões porque, ao abrir, não havia /hunt importada e conferida.
pub const REABRIR: &str = "Para ligar nas contas, feche e abra o app: o navegador das contas só aceita a /hunt se ela já estiver importada quando o app abre.";
const PRESA: &str = "A /hunt fica desligada até você fechar e abrir o app: a pasta de uma extensão recusada não pôde sair do lugar.";
/// ID da /hunt for PokeIdle na Chrome Web Store (analise-27-12-extensoes.md). Uma pasta de outro ID, no navegador ou com
/// `key`/`id` no manifesto, não é a /hunt.
pub const ID_DA_HUNT: &str = "mhnplloljgchpfpcpbhmcokmnefodjnh";
/// Pasta que versões antigas do app usavam para o Rotom Sniper, dentro de [`PASTA`].
const PASTA_DO_SNIPER: &str = "rotom-sniper";

/// As extensões que o app aceita: só a /hunt. Fica um enum para o resto do app falar dela pelo nome.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Qual {
    Hunt,
}

impl Qual {
    pub const TODAS: [Qual; 1] = [Qual::Hunt];

    /// O campo das preferências e o começo dos pedidos.
    pub fn chave(self) -> &'static str {
        "hunt"
    }
    pub fn pasta(self) -> &'static str {
        "hunt-for-pokeidle"
    }
    pub fn titulo(self) -> &'static str {
        "/hunt for PokeIdle"
    }
    fn artigo(self) -> &'static str {
        "a"
    }
    /// O nome E o ID da loja: a cópia do navegador só vale na pasta desse ID.
    fn alvo(self) -> Alvo<'static> {
        Alvo { store_id: Some(ID_DA_HUNT), nome: copia::HUNT.nome }
    }
}

/// Este nome, que o navegador diz, é de uma extensão que o app já pôs num perfil (a /hunt, ou o Rotom Sniper de uma versão
/// antiga)? Essas o app desliga quando não devem estar ligadas. Todo perfil do WebView2 já traz extensões internas da Microsoft
/// (o leitor de PDF e a área de transferência, na versão 158), que ele não deixa desligar: o app não mexe nelas.
pub fn e_nossa(nome: &str) -> bool {
    let manifesto = Js::obj([("name", Js::Str(nome.into()))]);
    // O Sniper amostrado traz o nome com "Ã©" no lugar de "é" (analise-27-12-extensoes.md): basta começar por "Rotom Sniper".
    let comeco: Vec<&str> = nome.split_whitespace().take(2).collect();
    copia::is_hunt(&manifesto) || copia::is_rotom(&manifesto) || comeco.join(" ").eq_ignore_ascii_case("rotom sniper")
}

// ---- disco ----

/// Quantos nomes o arquivo tem no disco (hardlinks). None: não deu para saber, e o arquivo é recusado.
pub type ContarNomes = fn(&Path) -> Option<u64>;

/// A contagem do Unix. No Windows o Rust não a oferece, e quem responde é `rust/app`, por [`crate::nucleo::Mundo`].
pub fn nomes_do_arquivo(arquivo: &Path) -> Option<u64> {
    #[cfg(unix)]
    return fs::symlink_metadata(arquivo).ok().map(|m| std::os::unix::fs::MetadataExt::nlink(&m));
    #[cfg(not(unix))]
    {
        let _ = arquivo;
        None
    }
}

struct DiscoReal(ContarNomes);

fn falha(e: std::io::Error) -> FalhaDisco {
    if e.kind() == ErrorKind::NotFound { FalhaDisco::NaoExiste } else { FalhaDisco::Outra }
}

impl Disco for DiscoReal {
    fn estado(&mut self, caminho: &str) -> Result<Estado, FalhaDisco> {
        let m = fs::symlink_metadata(caminho).map_err(falha)?;
        // `is_symlink` do Rust inclui as junções do Windows.
        let tipo = match m.file_type() {
            t if t.is_symlink() => Tipo::Link,
            t if t.is_dir() => Tipo::Pasta,
            t if t.is_file() => Tipo::Arquivo,
            _ => Tipo::Outro,
        };
        let links = if tipo == Tipo::Arquivo { (self.0)(Path::new(caminho)).ok_or(FalhaDisco::Outra)? } else { 1 };
        Ok(Estado { tipo, links, tamanho: m.len() })
    }
    fn listar(&mut self, pasta: &str) -> Result<Vec<String>, FalhaDisco> {
        let nomes = fs::read_dir(pasta).map_err(falha)?.map(|e| e.map_err(falha)?.file_name().into_string().map_err(|_| FalhaDisco::Outra));
        nomes.collect()
    }
    fn ler(&mut self, arquivo: &str, maximo: u64) -> Result<Vec<u8>, FalhaDisco> {
        let mut dados = Vec::new();
        File::open(arquivo).and_then(|f| f.take(maximo + 1).read_to_end(&mut dados)).map_err(falha)?;
        Ok(dados)
    }
}

/// O navegador e o antivírus soltam os arquivos um instante depois de avisar. No Windows, vale insistir um pouco.
fn insistir(mut f: impl FnMut() -> std::io::Result<()>) -> std::io::Result<()> {
    for _ in 0..if cfg!(windows) { 20 } else { 0 } {
        match f() {
            Err(e) if e.kind() != ErrorKind::NotFound => std::thread::sleep(Duration::from_millis(100)),
            r => return r,
        }
    }
    f()
}

impl DiscoEscrita for DiscoReal {
    fn criar_pasta(&mut self, pasta: &str) -> Result<(), FalhaDisco> {
        fs::create_dir_all(pasta).map_err(falha)
    }
    fn remover_tudo(&mut self, caminho: &str) -> Result<(), FalhaDisco> {
        let r = match fs::symlink_metadata(caminho) {
            Ok(m) if m.is_dir() => insistir(|| fs::remove_dir_all(caminho)),
            // Uma junção do Windows é apagada como pasta; o que ela aponta não é tocado.
            Ok(_) => fs::remove_file(caminho).or_else(|e| fs::remove_dir(caminho).map_err(|_| e)),
            Err(e) => Err(e),
        };
        match r {
            Err(e) if e.kind() != ErrorKind::NotFound => Err(FalhaDisco::Outra),
            _ => Ok(()),
        }
    }
    fn renomear(&mut self, de: &str, para: &str) -> Result<(), FalhaDisco> {
        insistir(|| fs::rename(de, para)).map_err(falha)
    }
    fn copiar_arquivo(&mut self, de: &str, para: &str) -> Result<(), FalhaDisco> {
        // Só o conteúdo, num arquivo que não existia: sem atributos como "somente leitura", que travariam a troca seguinte.
        let mut origem = File::open(de).map_err(falha)?;
        let mut destino = OpenOptions::new().write(true).create_new(true).open(para).map_err(falha)?;
        std::io::copy(&mut origem, &mut destino).and_then(|_| destino.sync_all()).map_err(falha)
    }
}

// ---- conferência ----

/// Permissões que passam por cima da lista de sites, ou saem do navegador.
const PROIBIDAS: [&str; 9] =
    ["debugger", "nativeMessaging", "proxy", "pageCapture", "tabCapture", "desktopCapture", "management", "declarativeNetRequest", "declarativeNetRequestWithHostAccess"];

/// Este padrão de sites do manifesto cobre alguma página de login, ou os arquivos do computador? O que não se lê, cobre.
fn alcanca_login(padrao: &str) -> bool {
    let Some((_, resto)) = padrao.split_once("://") else { return true };
    let servidor = resto.split(['/', ':']).next().unwrap_or_default().trim_end_matches('.').to_ascii_lowercase();
    let (base, com_filhos) = servidor.strip_prefix("*.").map_or((servidor.as_str(), false), |b| (b, true));
    base.is_empty() || base.contains('*') || PROVEDORES_DE_LOGIN.iter().any(|p| *p == base || (com_filhos && p.ends_with(&format!(".{base}"))))
}

/// As contas entram pelo Google, Discord, Kick e Twitch na mesma página em que jogam. Uma extensão com acesso a esses sites
/// leria a senha digitada.
fn conferir_alcance(manifesto: &Js) -> Result<(), String> {
    let lista = |v: Option<&Js>| v.and_then(Js::as_arr).unwrap_or_default().iter().filter_map(Js::as_str).map(String::from).collect::<Vec<_>>();
    let mut sites = Vec::new();
    for chave in ["permissions", "optional_permissions"] {
        for p in lista(manifesto.get(chave)) {
            if p == "<all_urls>" || p.contains("://") {
                sites.push(p);
            } else if PROIBIDAS.contains(&p.as_str()) {
                return Err(format!("Recusada: esta versão pede a permissão {p}, que passa por cima das proteções do app."));
            }
        }
    }
    for chave in ["host_permissions", "optional_host_permissions"] {
        sites.extend(lista(manifesto.get(chave)));
    }
    for s in manifesto.get("content_scripts").and_then(Js::as_arr).unwrap_or_default() {
        sites.extend(lista(s.get("matches")));
    }
    match sites.iter().find(|s| alcanca_login(s)) {
        Some(s) => {
            let s: String = s.chars().filter(|c| !c.is_control()).take(80).collect();
            Err(format!("Recusada: esta versão pede acesso a {s}, o que inclui páginas de login ou arquivos. Neste app, extensão só entra no jogo."))
        }
        None => Ok(()),
    }
}

/// Uma cópia que passou por tudo. Enquanto existir, o Windows não deixa ninguém gravar, apagar ou renomear os arquivos dela.
struct Conferida {
    versao: String,
    impressao: String,
    _trancas: Vec<File>,
}

/// Abre para ler e, no Windows, só deixa os outros lerem também.
fn trancar(arquivo: &str) -> std::io::Result<File> {
    let mut o = OpenOptions::new();
    o.read(true);
    #[cfg(windows)]
    std::os::windows::fs::OpenOptionsExt::share_mode(&mut o, 1); // FILE_SHARE_READ
    o.open(arquivo)
}

fn arquivos(pasta: &str, relativo: &str, disco: &mut DiscoReal, saida: &mut Vec<(String, String)>) -> Result<(), copia::Erro> {
    for nome in disco.listar(pasta)? {
        let caminho = ESTILO.juntar(pasta, &[&nome]).ok_or(guarda::Erro::Invalida)?;
        let relativo = format!("{relativo}{nome}");
        match disco.estado(&caminho)?.tipo {
            Tipo::Pasta => arquivos(&caminho, &format!("{relativo}/"), disco, saida)?,
            _ => saida.push((relativo, caminho)),
        }
    }
    Ok(())
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Tranca, confere a árvore e o manifesto e tira a impressão do que está trancado.
fn conferir(pasta: &str, qual: Qual, nomes: ContarNomes) -> Result<Conferida, String> {
    let texto = |e: copia::Erro| e.to_string();
    let disco = &mut DiscoReal(nomes);
    // Primeiro os limites de tamanho e quantidade: só depois vale abrir tudo.
    guarda::inspect_tree(pasta, ESTILO, disco).map_err(|e| texto(e.into()))?;
    let mut lista = Vec::new();
    arquivos(pasta, "", disco, &mut lista).map_err(texto)?;
    lista.sort();
    let mut trancas = Vec::new();
    for (_, caminho) in &lista {
        trancas.push(trancar(caminho).map_err(|e| texto(falha(e).into()))?);
    }
    guarda::inspect_tree(pasta, ESTILO, disco).map_err(|e| texto(e.into()))?;
    let manifesto = guarda::read(pasta, ESTILO, disco).map_err(|e| texto(e.into()))?;
    if !(qual.alvo().nome)(&manifesto) {
        return Err(texto(copia::Erro::Nome));
    }
    guarda::identity(&manifesto, qual.alvo().store_id, None).map_err(|e| texto(e.into()))?;
    conferir_alcance(&manifesto)?;
    let (mut cripto, mut soma) = (CriptoReal, String::new());
    for ((relativo, _), arquivo) in lista.iter().zip(&trancas) {
        let mut dados = Vec::new();
        arquivo.take(32 * MIB + 1).read_to_end(&mut dados).map_err(|e| texto(falha(e).into()))?;
        soma += &format!("{relativo}\0{}\n", hex(&cripto.sha256(&dados)));
    }
    let versao = manifesto.get("version").and_then(Js::as_str).unwrap_or_default().to_string();
    Ok(Conferida { versao, impressao: hex(&cripto.sha256(soma.as_bytes())), _trancas: trancas })
}

// ---- preparar (fora da fila do app: pode copiar muitos arquivos) ----

pub enum Origem {
    /// A versão mais nova que estiver no Chrome, Edge, Brave, Vivaldi ou Opera.
    Navegador,
    Pasta(String),
}

/// Uma cópia conferida, ao lado da instalada, à espera da troca.
pub struct Pronta {
    preparada: Preparada,
    versao: String,
    impressao: String,
    origem: String,
}

fn destino(base: &Path, qual: Qual) -> String {
    base.join(PASTA).join(qual.pasta()).to_string_lossy().into_owned()
}

/// Acha a origem, confere, copia para `<destino>.novo` e confere a cópia. Não toca na versão instalada nem no que a página usa.
pub fn preparar(base: &Path, qual: Qual, origem: Origem, env: &dyn Fn(&str) -> Option<String>, nomes: ContarNomes) -> Result<Pronta, String> {
    let (artigo, titulo) = (qual.artigo(), qual.titulo());
    let disco = &mut DiscoReal(nomes);
    let (pasta, rotulo) = match origem {
        Origem::Pasta(p) => (p, "pasta escolhida".to_string()),
        Origem::Navegador => {
            let achada = copia::find_installed(env, qual.alvo(), ESTILO, disco).into_iter().next();
            let a = achada.ok_or_else(|| {
                format!("Não encontrei {artigo} {titulo} no Chrome, Edge, Brave, Opera ou Vivaldi. Instale pela Chrome Web Store ou use \"Escolher pasta…\".")
            })?;
            (a.dir, format!("{} ({})", a.navegador, a.perfil))
        }
    };
    let destino = destino(base, qual);
    let preparada = copia::prepare_extension(&pasta, &destino, qual.alvo(), ESTILO, disco).map_err(|e| match e {
        copia::Erro::Nome => format!("A pasta não parece ser d{artigo} {titulo}."),
        e => e.to_string(),
    })?;
    // Solta as trancas: a troca renomeia a pasta. A impressão é conferida de novo depois dela.
    match conferir(&format!("{destino}.novo"), qual, nomes) {
        Ok(c) => Ok(Pronta { preparada, versao: c.versao, impressao: c.impressao, origem: rotulo }),
        Err(e) => {
            descartar(base, qual, nomes);
            Err(e)
        }
    }
}

fn descartar(base: &Path, qual: Qual, nomes: ContarNomes) {
    let _ = DiscoReal(nomes).remover_tudo(&format!("{}.novo", destino(base, qual)));
}

// ---- o que o app sabe de cada uma ----

/// O que foi aprovado. Durante uma troca valem as duas impressões: uma queda no meio não perde nenhuma.
#[derive(Clone, Default)]
struct Aprovada {
    versao: String,
    impressoes: Vec<String>,
}

impl Aprovada {
    fn durante_a_troca(&self, anterior: Option<&Aprovada>) -> Aprovada {
        let impressoes = self.impressoes.iter().chain(anterior.iter().flat_map(|a| &a.impressoes)).cloned().collect();
        Aprovada { versao: self.versao.clone(), impressoes }
    }
}

#[derive(Default)]
enum Situacao {
    #[default]
    Ausente,
    Boa(Conferida),
    /// Importada, mas os arquivos não são mais os aprovados. Não carrega.
    Recusada { versao: String },
}

/// Uma importação em andamento.
struct Operacao {
    id: u64,
    /// A geração da trava: travou no meio, não vale mais.
    geracao: u64,
    pronta: Option<Box<Pronta>>,
    /// O que a tela vai ouvir quando as contas também estiverem prontas.
    fim: Result<(), String>,
}

/// O que se sabe das extensões ligadas no perfil de uma conta. Fora de `Confirmado`, o jogo não abre, e nada é apagado nem trocado.
#[derive(Default, Clone, Copy, PartialEq)]
enum Perfil {
    #[default]
    Confirmado,
    /// Pode ter algo de outra vez.
    Conferir,
    /// O navegador deixou de confirmar. O pedido sem resposta ainda pode terminar, até depois de uma conferência boa: só fechando
    /// o programa se volta a saber.
    Perdido,
}

#[derive(Default)]
struct Extensao {
    situacao: Situacao,
    operacao: Option<Operacao>,
    mensagem: String,
    carregada: [bool; CONTAS],
}

pub(crate) struct Extensoes {
    base: PathBuf,
    nomes: ContarNomes,
    lista: [Extensao; 1],
    /// Por que o navegador das contas nasce sem suporte a extensões. Assim nenhuma funciona, e não há perfil a acertar.
    desligadas: Option<&'static str>,
    perfis: [Perfil; CONTAS],
    /// O jogo desta conta espera a confirmação para abrir.
    abrir: [bool; CONTAS],
    /// A pessoa pediu para ligar esta, nesta conta. Só vai para as preferências depois de carregar.
    ligando: Option<(Qual, usize)>,
    /// Na abertura, a cópia antiga do Rotom Sniper saiu da pasta do app.
    sniper_saiu: bool,
}

/// Na dúvida, existe.
fn existe(caminho: &str) -> bool {
    !fs::symlink_metadata(caminho).is_err_and(|e| e.kind() == ErrorKind::NotFound)
}

impl Extensoes {
    /// Chamar ANTES de existir qualquer página: o navegador carrega sozinho, ao nascer, o que ficou instalado no perfil.
    /// `desde_o_inicio`: o navegador das contas aceita extensões mesmo sem /hunt conferida (só os testes e a primeira fase da
    /// conferência automática, com páginas sintéticas). Devolve o que a pessoa precisa saber.
    pub(crate) fn abrir(base: &Path, nomes: ContarNomes, desde_o_inicio: bool) -> (Extensoes, Vec<(Qual, String)>) {
        let mut e = Extensoes { base: base.into(), nomes, lista: Default::default(), desligadas: None, perfis: Default::default(), abrir: Default::default(), ligando: None, sniper_saiu: false };
        let mut avisos = Vec::new();
        // O Rotom Sniper é recusado: a cópia que uma versão antiga deixou sai antes de o navegador nascer, para ele não a achar.
        let sniper = base.join(PASTA).join(PASTA_DO_SNIPER).to_string_lossy().into_owned();
        let mut disco = DiscoReal(nomes);
        for fim in ["", ".novo", ".recusada", ".json"] {
            let caminho = format!("{sniper}{fim}");
            if existe(&caminho) {
                e.sniper_saiu |= disco.remover_tudo(&caminho).is_ok();
            }
        }
        if existe(&sniper) {
            e.desligadas = Some(PRESA);
        }
        for qual in Qual::TODAS {
            let destino = destino(base, qual);
            let conferida = match e.aprovada(qual) {
                Some(aprovada) => e.reconferir(qual, &aprovada),
                None if existe(&destino) => Err(e.recusar(qual, "?", "Não achei o registro de quando ela foi importada.".into())),
                None => Ok(()),
            };
            if let Err(motivo) = conferida {
                // Fora do lugar, o navegador não a encontra.
                if existe(&destino) {
                    let _ = disco.remover_tudo(&format!("{destino}.recusada")).and_then(|_| disco.renomear(&destino, &format!("{destino}.recusada")));
                }
                // Continua lá: o navegador poderia rodá-la ao nascer, antes de qualquer conferência.
                if existe(&destino) {
                    e.desligadas = e.desligadas.or(Some(PRESA));
                }
                avisos.push((qual, motivo));
            }
            if !matches!(e.lista[qual as usize].situacao, Situacao::Boa(_)) && copia::copia_guardada(&destino, ESTILO, &mut DiscoReal(nomes)) {
                e.lista[qual as usize].mensagem = copia::AVISO_COPIA_GUARDADA.into();
            }
        }
        // Sem nenhuma conferida, o navegador das contas nasce sem extensões, e as telas ficam no mesmo navegador delas.
        let alguma = e.lista.iter().any(|x| matches!(x.situacao, Situacao::Boa(_)));
        if !alguma && !desde_o_inicio {
            e.desligadas = e.desligadas.or(Some(REABRIR));
        }
        if e.desligadas.is_none() && base.join(PASTA).exists() {
            e.perfis = [Perfil::Conferir; CONTAS];
        }
        (e, avisos)
    }

    fn arquivo(&self, qual: Qual) -> String {
        format!("{}.json", destino(&self.base, qual))
    }

    /// None: nada foi importado. Um arquivo que não se lê vale como "nada aprovado", e a extensão é recusada.
    fn aprovada(&self, qual: Qual) -> Option<Aprovada> {
        let lido = match fs::read_to_string(self.arquivo(qual)) {
            Err(e) if e.kind() == ErrorKind::NotFound => return None,
            r => r.ok().and_then(|t| Js::parse(&t).ok()).map(|j| para_valor(&j)).unwrap_or_default(),
        };
        let impressoes = lido["impressoes"].as_array().into_iter().flatten().filter_map(|v| v.as_str().map(String::from)).collect();
        Some(Aprovada { versao: lido["versao"].as_str().unwrap_or("?").chars().take(24).collect(), impressoes })
    }

    fn aprovar(&self, qual: Qual, a: Option<&Aprovada>, sorteio: &str) -> Result<(), String> {
        let destino = self.arquivo(qual);
        let r = match a {
            None => preferencias::gravacao::DiscoGravacao::remover(&mut Gravador, &destino),
            Some(a) => {
                let texto = json!({ "versao": a.versao, "impressoes": a.impressoes }).to_string();
                write_restricted(&mut Gravador, &destino, &temporary_path(&destino, std::process::id(), sorteio), texto.as_bytes())
            }
        };
        r.map_err(|e| format!("Não foi possível guardar a conferência da extensão ({}).", e.codigo.unwrap_or_default()))
    }

    /// Confere a cópia instalada contra o que foi aprovado. O que não bate vira [`Situacao::Recusada`].
    fn reconferir(&mut self, qual: Qual, aprovada: &Aprovada) -> Result<(), String> {
        let achada = conferir(&destino(&self.base, qual), qual, self.nomes);
        let e = &mut self.lista[qual as usize];
        let motivo = match achada {
            Ok(c) if aprovada.impressoes.contains(&c.impressao) => {
                e.situacao = Situacao::Boa(c);
                return Ok(());
            }
            Ok(_) => "Os arquivos mudaram depois de importados.".to_string(),
            Err(m) => m,
        };
        Err(self.recusar(qual, &aprovada.versao, motivo))
    }

    fn recusar(&mut self, qual: Qual, versao: &str, motivo: String) -> String {
        let e = &mut self.lista[qual as usize];
        e.situacao = Situacao::Recusada { versao: versao.into() };
        e.mensagem = format!("Não carreguei. {motivo} Importe de novo para voltar a usar.");
        motivo
    }

    /// O que a tela mostra (`state()`), com as contas ligadas nas preferências. Sem nada importado, tudo aparece desligado.
    pub(crate) fn estado(&self, qual: Qual, config: &Value) -> Value {
        let e = &self.lista[qual as usize];
        let versao = match &e.situacao {
            Situacao::Ausente => "",
            Situacao::Boa(c) => &c.versao,
            Situacao::Recusada { versao } => versao,
        };
        let ligadas: Vec<bool> = (0..CONTAS).map(|i| self.ligada(qual, i, config)).collect();
        let falta = match self.desligadas {
            Some(motivo) if self.importada(qual) => motivo,
            None if matches!(e.situacao, Situacao::Boa(_)) && !ligadas.contains(&true) => "Falta ligar: marque as contas em que deve rodar.",
            _ => "",
        };
        let mensagem = format!("{} {falta}", e.mensagem);
        json!({ "installed": self.importada(qual), "version": versao, "cockpit": false, "busy": e.operacao.is_some(), "message": mensagem.trim(), "autoUpdate": false,
            "enabled": ligadas, "loaded": e.carregada })
    }

    pub(crate) fn na_conta(&self, qual: Qual, i: usize, config: &Value) -> Value {
        json!({ "enabled": self.ligada(qual, i, config), "loaded": self.lista[qual as usize].carregada[i] })
    }

    fn importada(&self, qual: Qual) -> bool {
        !matches!(self.lista[qual as usize].situacao, Situacao::Ausente)
    }

    fn ligada(&self, qual: Qual, i: usize, config: &Value) -> bool {
        self.desligadas.is_none() && self.importada(qual) && (self.ligando == Some((qual, i)) || sim(&config[qual.chave()]["enabled"][i]))
    }

    /// Um pedido de importar que nem saiu do núcleo.
    pub(crate) fn desistir(&mut self, qual: Qual) {
        self.lista[qual as usize].operacao = None;
    }
}

impl Nucleo {
    fn extensao(&mut self, qual: Qual) -> &mut Extensao {
        &mut self.extensoes.lista[qual as usize]
    }

    /// O navegador das contas deve nascer com suporte a extensões? Perguntar antes de criar a primeira página.
    pub fn extensoes_ligadas(&self) -> bool {
        self.extensoes.desligadas.is_none()
    }

    /// Os avisos da abertura, com o registro já aberto.
    pub(crate) fn avisar_extensoes(&mut self, avisos: Vec<(Qual, String)>) {
        if self.extensoes.sniper_saiu {
            self.anotar("info", "extensoes", "A cópia antiga do Rotom Sniper saiu da pasta do app: ele é recusado nesta versão");
        }
        for (qual, motivo) in avisos {
            self.recusou_extensao(qual, &motivo);
        }
    }

    /// Nenhuma conta fica com esta escolhida. Sem disco, vale até fechar.
    fn desarmar(&mut self, qual: Qual) {
        let nenhuma = Value::from(vec![false; CONTAS]);
        if self.config[qual.chave()]["enabled"] != nenhuma {
            self.mudar_mesmo_sem_gravar(|c| c[qual.chave()]["enabled"] = nenhuma);
        }
    }

    /// Recusada, ela sai da escolha de todas as contas: importar de novo não a religa sem a pessoa marcar outra vez.
    fn recusou_extensao(&mut self, qual: Qual, motivo: &str) {
        self.anotar("aviso", "extensoes", &format!("A conferência recusou {} {} ({motivo})", qual.artigo(), qual.titulo()));
        self.desarmar(qual);
        self.avisos.extensao(qual.titulo());
        self.pedir(Efeito::Publicar);
    }

    /// Pedidos `hunt-import`, `hunt-folder`, `hunt-enabled` e `hunt-remove` da tela principal (os do Sniper são proibidos no
    /// catálogo e nem chegam aqui). O app já não está travado aqui.
    pub(crate) fn da_extensao(&mut self, nome: &str, valor: Option<&Value>) -> Result<Value, String> {
        let Some(acao) = nome.strip_prefix("hunt-") else { return Err(crate::catalogo::PROIBIDO.into()) };
        let qual = Qual::Hunt;
        let (artigo, titulo) = (qual.artigo(), qual.titulo());
        if (acao == "enabled") != valor.is_some() {
            return Err("Valor inválido".into());
        }
        if self.extensao(qual).operacao.is_some() {
            return Err(format!("Aguarde a operação d{artigo} {titulo} em andamento."));
        }
        match acao {
            "import" | "folder" => {
                let id = self.adiar();
                let geracao = self.trava.geracao();
                self.extensao(qual).operacao = Some(Operacao { id, geracao, pronta: None, fim: Ok(()) });
                self.pedir(Efeito::PrepararExtensao { operacao: id, qual, escolher: acao == "folder" });
                self.pedir(Efeito::Publicar);
                return Ok(Value::Null);
            }
            "remove" => {
                if !self.extensoes.importada(qual) {
                    return Err(format!("{titulo} não está importad{artigo}."));
                }
                let tinha: Vec<bool> = (0..CONTAS).map(|i| self.extensao(qual).carregada[i] || self.extensoes.perfis[i] != Perfil::Confirmado).collect();
                self.desarmar(qual);
                // Todos os perfis precisam confirmar que a soltaram, inclusive os das contas desligadas.
                if self.extensoes_ligadas() {
                    self.extensoes.perfis = self.extensoes.perfis.map(|p| if p == Perfil::Perdido { p } else { Perfil::Conferir });
                }
                for (i, recarregar) in tinha.into_iter().enumerate() {
                    self.acertar_conta(i, Some(qual), recarregar);
                }
                self.pedir(Efeito::ApagarExtensao(qual));
            }
            _ => {
                let v = valor.unwrap_or(&Value::Null);
                let Some((i, liga)) = conta(&v["id"]).zip(v["enabled"].as_bool()) else { return Err("Conta inválida".into()) };
                if i >= self.quantas() {
                    return Err("Escolha o modo de 4 contas primeiro.".into());
                }
                if !self.extensoes.importada(qual) {
                    return Err(format!("Importe {artigo} {titulo} primeiro."));
                }
                if let Some(motivo) = self.extensoes.desligadas.filter(|_| liga) {
                    return Err(motivo.into());
                }
                if liga && self.contas[i].aberta {
                    // Só é gravado em extensoes_acertadas, depois de carregar: um pedido que dá erro não pode ligar sozinho mais tarde.
                    self.extensoes.ligando = Some((qual, i));
                    self.acertar_conta(i, None, true);
                } else {
                    self.mudar(|c| c[qual.chave()]["enabled"][i] = liga.into())?;
                    self.acertar_conta(i, None, true);
                }
                if liga && matches!(self.extensao(qual).situacao, Situacao::Recusada { .. }) {
                    self.extensoes.ligando = None;
                    self.pedir(Efeito::Publicar);
                    return Err(self.extensao(qual).mensagem.clone());
                }
            }
        }
        self.pedir(Efeito::Publicar);
        Ok(self.estado())
    }

    /// [`Nucleo::acertar_conta`] com o jogo ainda fechado: quem o abre é [`Nucleo::extensoes_acertadas`]. `false`: não há o que
    /// acertar.
    pub(crate) fn acertar_antes_de_abrir(&mut self, i: usize) -> bool {
        self.extensoes.abrir[i] = self.acertar_conta(i, None, false);
        self.extensoes.abrir[i]
    }

    /// Deixa na conta só as extensões que ela deve ter, conferidas agora. `menos`: uma que vai sair do lugar. `false`: não havia o
    /// que mudar no perfil.
    pub(crate) fn acertar_conta(&mut self, i: usize, menos: Option<Qual>, recarregar: bool) -> bool {
        if !self.extensoes_ligadas() {
            return false;
        }
        let mut pastas = Vec::new();
        for qual in Qual::TODAS {
            let quer = Some(qual) != menos && self.contas[i].aberta && self.extensoes.ligada(qual, i, &self.config);
            if quer && self.conferir_de_novo(qual) {
                pastas.push((qual, destino(&self.extensoes.base, qual)));
            }
        }
        let tinha = Qual::TODAS.iter().any(|q| self.extensoes.lista[*q as usize].carregada[i]);
        let acertar = !pastas.is_empty() || tinha || self.extensoes.perfis[i] != Perfil::Confirmado;
        if acertar {
            self.pedir(Efeito::AcertarExtensoes { conta: i, pastas, recarregar });
        }
        acertar
    }

    /// Antes de cada carga. Se os arquivos mudaram, ela sai também das contas em que já estava.
    fn conferir_de_novo(&mut self, qual: Qual) -> bool {
        let aprovada = match &self.extensao(qual).situacao {
            Situacao::Boa(c) => Aprovada { versao: c.versao.clone(), impressoes: vec![c.impressao.clone()] },
            _ => return false,
        };
        let Err(motivo) = self.extensoes.reconferir(qual, &aprovada) else { return true };
        self.recusou_extensao(qual, &motivo);
        for i in 0..CONTAS {
            if self.extensao(qual).carregada[i] {
                self.acertar_conta(i, Some(qual), true);
            }
        }
        false
    }

    /// Resposta de [`Efeito::AcertarExtensoes`]. `Err`: não se sabe o que ficou na conta, e o jogo não fica aberto nela. `Ok`: o
    /// navegador confirmou o que está ligado, com uma resposta por extensão pedida, na ordem.
    pub fn extensoes_acertadas(&mut self, i: usize, quais: &[Qual], recarregar: bool, r: Result<Vec<Result<(), String>>, String>) {
        let r = if self.extensoes.perfis[i] == Perfil::Perdido { Err(r.err().unwrap_or_else(|| "ele já tinha deixado de responder".into())) } else { r };
        self.extensoes.perfis[i] = if r.is_err() { Perfil::Perdido } else { Perfil::Confirmado };
        let abrir = std::mem::take(&mut self.extensoes.abrir[i]);
        let ligando = self.extensoes.ligando.take_if(|l| l.1 == i).map(|l| l.0);
        let numero = i + 1;
        let mut falhas = Vec::new();
        for qual in Qual::TODAS {
            let resposta = quais.iter().position(|q| *q == qual).and_then(|n| r.as_ref().ok()?.get(n));
            self.extensao(qual).carregada[i] = matches!(resposta, Some(Ok(())));
            let texto = match (&r, resposta) {
                (_, Some(Err(e))) => format!("Conta {numero}: {} {} não carregou ({e}).", qual.artigo(), qual.titulo()),
                // A recusada fica com o motivo dela.
                (Err(e), _) if matches!(self.extensao(qual).situacao, Situacao::Boa(_)) => {
                    format!("Conta {numero}: não consegui conferir as extensões ({e}), e o jogo não fica aberto assim. Feche e abra o app.")
                }
                _ => continue,
            };
            self.extensao(qual).mensagem = texto.clone();
            falhas.push(texto);
        }
        if let Err(e) = &r {
            self.anotar("aviso", "extensoes", &format!("Conta {numero:02}: as extensões não foram conferidas ({e})"));
        } else if !falhas.is_empty() {
            self.anotar("aviso", "extensoes", &format!("Conta {numero:02}: uma extensão não carregou ({})", falhas.join(" ")));
        }
        let mut falha = falhas.into_iter().next();
        let mut acertar_de_novo = false;
        if let Some(qual) = ligando {
            let ligou = self.extensao(qual).carregada[i];
            if ligou || sim(&self.config[qual.chave()]["enabled"][i]) {
                let gravou = self.mudar(|c| c[qual.chave()]["enabled"][i] = ligou.into());
                acertar_de_novo = ligou && gravou.is_err(); // Sem a escolha gravada, ela não fica.
                falha = falha.or(gravou.err());
            }
        }
        self.recusa_do_windows = falha.or(self.recusa_do_windows.take());
        if acertar_de_novo {
            self.acertar_conta(i, None, true);
        } else if self.contas[i].aberta {
            match r {
                Err(_) => {
                    if !abrir {
                        self.pedir(Efeito::Fechar(i));
                    }
                    self.nao_abrir(i, "Não abri o jogo: não sei quais extensões estão ligadas nesta conta. Feche e abra o app.");
                    self.pedir(Efeito::Organizar);
                }
                Ok(_) if abrir => self.pedir(Efeito::Abrir(i)),
                // O que a extensão pôs na página só entra, ou sai, com ela recarregada.
                Ok(_) if recarregar => self.recarregar(i, false),
                Ok(_) => {}
            }
        }
        self.pedir(Efeito::Publicar);
    }

    /// As contas que não confirmaram o que têm ligado, em texto. None: todas confirmaram.
    fn contas_incertas(&self) -> Option<String> {
        let quais: Vec<String> = (0..CONTAS).filter(|i| self.extensoes.perfis[*i] != Perfil::Confirmado).map(|i| (i + 1).to_string()).collect();
        (!quais.is_empty()).then(|| format!("não consegui confirmar que ela saiu destas contas: {}", quais.join(", ")))
    }

    /// Resposta de [`Efeito::PrepararExtensao`]. `Ok(None)`: a pessoa desistiu de escolher a pasta.
    pub fn extensao_preparada(&mut self, operacao: u64, r: Result<Option<Box<Pronta>>, String>) {
        let Some(qual) = Qual::TODAS.into_iter().find(|q| self.extensao(*q).operacao.as_ref().is_some_and(|o| o.id == operacao)) else { return };
        let vale = self.extensoes.lista[qual as usize].operacao.as_ref().is_some_and(|o| self.trava.vale(o.geracao));
        let pronta = match r {
            _ if !vale => {
                descartar(&self.extensoes.base, qual, self.extensoes.nomes);
                return self.terminar(qual, Err(BLOQUEADO.into()));
            }
            Ok(None) => return self.terminar(qual, Ok(None)),
            Err(e) => return self.terminar(qual, Err(e)),
            Ok(Some(p)) => p,
        };
        // Importada pela primeira vez, ou de novo depois de removida, ela começa desligada em todas.
        if !self.extensoes.importada(qual) {
            if let Err(e) = self.mudar(|c| c[qual.chave()]["enabled"] = json!([false, false, false, false])) {
                descartar(&self.extensoes.base, qual, self.extensoes.nomes);
                return self.terminar(qual, Err(e));
            }
        }
        if let Some(o) = &mut self.extensao(qual).operacao {
            o.pronta = Some(pronta);
        }
        // O navegador solta os arquivos antes da troca.
        for i in 0..CONTAS {
            if self.extensao(qual).carregada[i] || self.extensoes.perfis[i] != Perfil::Confirmado {
                self.acertar_conta(i, Some(qual), false);
            }
        }
        self.pedir(Efeito::TrocarExtensao(qual));
    }

    /// [`Efeito::TrocarExtensao`]: as contas já soltaram a versão antiga.
    pub fn trocar_extensao(&mut self, qual: Qual) {
        let Some(pronta) = self.extensao(qual).operacao.as_mut().and_then(|o| o.pronta.take()) else { return };
        if let Some(porque) = self.contas_incertas() {
            descartar(&self.extensoes.base, qual, self.extensoes.nomes);
            let fim = self.anunciar(qual, Err(format!("Nada foi importado: {porque}. Feche e abra o app e tente de novo.")));
            return self.voltar_e_concluir(qual, fim);
        }
        let Pronta { preparada, versao, impressao, origem } = *pronta;
        let anterior = self.extensoes.aprovada(qual);
        self.extensao(qual).situacao = Situacao::Ausente; // Solta as trancas.
        let nova = Aprovada { versao: versao.clone(), impressoes: vec![impressao] };
        let durante = nova.durante_a_troca(anterior.as_ref());
        let sorteio = self.mundo.sorteio(6);
        let r = self.extensoes.aprovar(qual, Some(&durante), &sorteio);
        let trocou = r.is_ok();
        let r = r.and_then(|_| preparada.efetivar(ESTILO, &mut DiscoReal(self.extensoes.nomes)).map_err(|e| e.to_string()));
        // Falhando esta segunda gravação, valem as duas impressões, e as duas são de cópias que a pessoa importou.
        let fica = if r.is_ok() { Some(&nova) } else { anterior.as_ref() };
        let gravou = if trocou { self.extensoes.aprovar(qual, fica, &sorteio) } else { Ok(()) };
        let conferida = fica.map_or(Ok(()), |a| self.extensoes.reconferir(qual, a));
        let r = r.and(conferida.map_err(|e| format!("A cópia nova não passou na conferência ({e})")));
        if let Err(e) = gravou {
            self.anotar("aviso", "extensoes", &format!("A conferência não foi guardada por inteiro ({e})"));
        }
        if r.is_ok() {
            let _ = DiscoReal(self.extensoes.nomes).remover_tudo(&format!("{}.recusada", destino(&self.extensoes.base, qual)));
        } else {
            descartar(&self.extensoes.base, qual, self.extensoes.nomes);
        }
        let texto = match anterior.map(|a| a.versao).filter(|v| *v != versao) {
            Some(antes) => format!("Atualizado da v{antes} para a v{versao} ({origem})."),
            None => format!("v{versao} importada de {origem}."),
        };
        let fim = self.anunciar(qual, r.map(|_| Some(texto)));
        self.voltar_e_concluir(qual, fim);
    }

    /// Volta para as contas ligadas: a nova ou, se a troca falhou, a que já estava. A tela só ouve a resposta depois disso, e
    /// uma conta que não carregou deixa o motivo no painel, no lugar do "importada".
    fn voltar_e_concluir(&mut self, qual: Qual, fim: Result<(), String>) {
        if let Some(o) = &mut self.extensao(qual).operacao {
            o.fim = fim;
        }
        for i in 0..CONTAS {
            if self.contas[i].aberta && self.extensoes.ligada(qual, i, &self.config) {
                self.acertar_conta(i, None, true);
            }
        }
        self.pedir(Efeito::ConcluirExtensao(qual));
    }

    /// [`Efeito::ConcluirExtensao`]: as contas já receberam o que tinham de receber.
    pub fn concluir_extensao(&mut self, qual: Qual) {
        if let Some(o) = self.extensao(qual).operacao.take() {
            self.responder(o.id, o.fim);
        }
        self.pedir(Efeito::Publicar);
    }

    /// Fim de uma importação que não chegou à troca: solta o painel e responde à tela, se ela ainda esperar.
    fn terminar(&mut self, qual: Qual, r: Result<Option<String>, String>) {
        let fim = self.anunciar(qual, r);
        if let Some(o) = &mut self.extensao(qual).operacao {
            o.fim = fim;
        }
        self.concluir_extensao(qual);
    }

    /// Conta ao registro e ao painel como a importação acabou.
    fn anunciar(&mut self, qual: Qual, r: Result<Option<String>, String>) -> Result<(), String> {
        match r {
            Ok(texto) => {
                if let Some(t) = texto {
                    self.anotar("info", "extensoes", &format!("Extensão importada: {t}"));
                    self.extensao(qual).mensagem = t;
                }
                Ok(())
            }
            Err(e) => {
                if e != BLOQUEADO {
                    self.anotar("aviso", "extensoes", &format!("A extensão não foi importada ({e})"));
                }
                Err(e)
            }
        }
    }

    /// [`Efeito::ApagarExtensao`]: as contas já responderam. Os dados que ela guardou nas contas não são tocados.
    pub fn apagar_extensao(&mut self, qual: Qual) {
        let sorteio = self.mundo.sorteio(6);
        let r = match self.contas_incertas() {
            Some(porque) => Err(format!("{} não foi removid{}: {porque}. Feche e abra o app e remova de novo.", qual.titulo(), qual.artigo())),
            None => self.extensoes.aprovar(qual, None, &sorteio), // Sem a aprovação nada carrega, mesmo que apagar os arquivos falhe no meio.
        };
        let r = r.and_then(|_| {
            self.extensao(qual).situacao = Situacao::Ausente; // Solta as trancas.
            let (destino, mut disco) = (destino(&self.extensoes.base, qual), DiscoReal(self.extensoes.nomes));
            ["", ".novo", ".recusada"].iter().map(|fim| disco.remover_tudo(&format!("{destino}{fim}"))).fold(Ok(()), Result::and).map_err(|_| {
                if existe(&destino) {
                    self.extensao(qual).situacao = Situacao::Recusada { versao: "?".into() }; // Dá para pedir de novo.
                }
                format!("{} não carrega mais, mas parte dos arquivos ficou na pasta do app: outro programa pode estar usando.", qual.titulo())
            })
        });
        match r {
            Ok(()) => {
                self.anotar("info", "extensoes", &format!("Extensão removida: {}", qual.titulo()));
                self.extensao(qual).mensagem = format!("{} removid{} do app.", qual.titulo(), qual.artigo());
            }
            Err(e) => {
                self.anotar("aviso", "extensoes", &format!("A extensão não foi removida por inteiro ({e})"));
                self.extensao(qual).mensagem = e.clone();
                self.recusa_do_windows = Some(e);
            }
        }
        self.pedir(Efeito::Publicar);
    }
}

#[cfg(test)]
mod testes {
    use super::*;

    #[test]
    fn as_internas_do_navegador_nao_sao_nossas() {
        assert!(["Rotom Sniper", "Rotom Sniper - Assistente PokéIdle", "Rotom Sniper - Assistente PokÃ©Idle", "/hunt for PokeIdle", "hunt for Poke Idle"].iter().all(|n| e_nossa(n)));
        assert!(!["Microsoft Clipboard Extension", "Microsoft Edge PDF Viewer", "Rotom", "", "Auto Hunt for PokeIdle"].iter().any(|n| e_nossa(n)));
    }

    #[test]
    fn padrao_de_site_que_cobre_login_ou_arquivos() {
        for p in ["<all_urls>", "*://*/*", "https://*/*", "https://accounts.google.com/*", "*://*.google.com/*", "https://*.com/*", "https://discord.com/*", "https://*.twitch.tv/x",
            "https://ID.TWITCH.TV/*", "https://kick.com./*", "https://kick.com:443/*", "file:///*", "https://*kick.com/*", "", "qualquer coisa"] {
            assert!(alcanca_login(p), "{p}");
        }
        for p in ["https://pokeidle.io/*", "https://*.pokeidle.io/*", "*://pokeidle.io/*", "https://api.exemplo.invalid/*", "https://www.google.com/*", "https://naokick.com/*", "https://api.kick.com/*"] {
            assert!(!alcanca_login(p), "{p}");
        }
    }

    /// O app pode cair entre as duas gravações da troca: a antiga e a nova precisam valer enquanto isso.
    #[test]
    fn durante_a_troca_valem_as_duas() {
        let a = |v: &str, i: &str| Aprovada { versao: v.into(), impressoes: vec![i.into()] };
        let d = a("2.0", "nova").durante_a_troca(Some(&a("1.0", "antiga")));
        assert_eq!((d.versao.as_str(), d.impressoes), ("2.0", vec!["nova".to_string(), "antiga".into()]));
        assert_eq!(a("2.0", "nova").durante_a_troca(None).impressoes, ["nova"]);
    }

    #[test]
    fn alcance_olha_todos_os_lugares_do_manifesto() {
        let ver = |campos: &str| conferir_alcance(&Js::parse(&format!("{{{campos}}}")).unwrap());
        for ruim in [r#""permissions":["<all_urls>"]"#, r#""permissions":["storage","https://kick.com/*"]"#, r#""optional_permissions":["*://*/*"]"#, r#""host_permissions":["https://pokeidle.io/*","*://*.google.com/*"]"#,
            r#""optional_host_permissions":["https://*/*"]"#, r#""content_scripts":[{"matches":["https://pokeidle.io/*"]},{"matches":["https://discord.com/*"]}]"#,
            r#""permissions":["debugger"]"#, r#""permissions":["nativeMessaging"]"#, r#""optional_permissions":["proxy"]"#, r#""permissions":["declarativeNetRequest"]"#] {
            assert!(ver(ruim).unwrap_err().starts_with("Recusada: "), "{ruim}");
        }
        ver(r#""permissions":["storage","tabs","scripting","alarms"],"host_permissions":["https://*.pokeidle.io/*"],"content_scripts":[{"matches":["https://pokeidle.io/*"]}]"#).unwrap();
        ver("").unwrap();
    }
}
