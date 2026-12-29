//! A extensão /hunt for PokeIdle nas contas do jogo (`createRotomSniper` de `src/rotom-sniper.js`, só com a /hunt): importar,
//! ligar por conta, desligar e remover. A conferência e a troca de arquivos são de `suporte`. É código de outro autor rodando
//! aqui dentro, e só para CONSULTA (os Termos do jogo, revisão de 28/12/2026, permitem consultar dados citando a /hunt), então:
//!
//! - só a /hunt entra, e só do navegador: da pasta do ID da loja no perfil (o navegador a escreve ao instalar da Chrome Web
//!   Store). A pasta escolhida à mão saiu. O manifesto tem de pedir só o que a /hunt 1.0.36 da loja declara: nenhuma
//!   permissão, scripts só em https://pokeidle.io/*, o endereço de atualização da loja, nada de trabalhador nem de arquivos
//!   expostos à página ([`conferir_manifesto`]). Vale em todos os caminhos: importar, reimportar e cada carga, inclusive a
//!   cópia aprovada por uma versão anterior do app;
//! - o Rotom Sniper continua recusado (compra sozinho): o pedido dele é proibido no catálogo, as marcas dele (nome, arquivos,
//!   o pedido de compra no código) recusam a cópia, e a cópia que uma versão antiga tenha deixado na pasta do app é apagada
//!   antes de o navegador nascer. O app não lê nada da /hunt e não decide nada pelo que ela mostra; não há atualização sozinha;
//! - nada vem ligado: a pessoa importa e depois liga, conta por conta. A escolha só vale presa à impressão da cópia em que foi
//!   feita (`hunt.impressao` nas preferências): sem ela, ou com a de outra cópia, está desligada. Por isso preferências que
//!   faltam, estragadas, de versões antigas ou de backup não ligam nada, e uma versão nova volta desligada em todas. Ligar
//!   que dá erro não fica salvo. Uma cópia recusada volta desligada em todas, e importar de novo não a religa;
//! - o navegador das CONTAS só nasce com suporte a extensões se, ao abrir o app, a /hunt estava importada e passou na
//!   conferência ([`Extensoes::abrir`]). Sem isso, nenhuma extensão roda, nem a que ficou no perfil; depois de importar pela
//!   primeira vez é preciso fechar e abrir o app. As telas do app e as lives ficam sempre em navegadores sem extensões;
//! - o jogo só abre depois de o navegador confirmar o que está ligado no perfil, e só se diz "removida" com todos confirmados;
//! - o app guarda a impressão digital (SHA-256) do que foi importado e a confere antes de CADA carga, inclusive antes de o
//!   navegador nascer, porque ele carrega sozinho o que ficou instalado no perfil. O que não bate não carrega;
//! - uma versão que alcance as páginas de login, ou o computador, ou peça permissões que passam por cima das proteções, é
//!   recusada.
//!
//! A impressão detecta troca e estrago. Não prova quem fez a extensão: o app não confere a assinatura da loja
//! (`_metadata/verified_contents.json`). A origem vale pela pasta do ID da loja que o navegador escreveu; quem já grava na
//! pasta do usuário consegue imitá-la, e o código de uma versão nova da loja não foi revisado (só o que ela pode alcançar).
//! A /hunt roda dentro da página do jogo, onde também se faz login, e manda medições de caça a um servidor do autor dela.
use crate::bloqueio::BLOQUEADO;
use crate::disco::Disco as Gravador;
use crate::js::{conta, para_valor, sim};
use crate::nucleo::{Efeito, Nucleo, CONTAS};
use preferencias::gravacao::{temporary_path, write_restricted};
use registro::js::{trim, Js};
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

/// O endereço de atualização da Chrome Web Store, que ela grava no manifesto de tudo o que publica.
const LOJA: &str = "https://clients2.google.com/service/update2/crx";
/// O único site em que a /hunt da loja roda.
const SITE_DO_JOGO: &str = "https://pokeidle.io/*";
/// O nome, exatamente como no manifesto da loja.
const NOME_DA_HUNT: &str = "/hunt for PokeIdle";
/// Os campos do manifesto da /hunt 1.0.36 da loja (analise-27-12-extensoes.md), mais o `key` que o navegador acrescenta ao
/// instalar e textos que não dão poder nenhum. Qualquer outro campo (trabalhador, arquivos expostos à página, conversa com
/// sites, páginas próprias, permissões…) é recusado: ela não pede nada disso.
const CAMPOS: [&str; 15] = ["manifest_version", "name", "version", "description", "icons", "content_scripts", "update_url", "key", "short_name", "author",
    "homepage_url", "version_name", "default_locale", "current_locale", "minimum_chrome_version"];
/// A /hunt da loja não pede permissão nenhuma: estes campos só passam vazios.
const SEM_PERMISSAO: [&str; 4] = ["permissions", "optional_permissions", "host_permissions", "optional_host_permissions"];
/// O que cada grupo de scripts dela usa.
const CAMPOS_DO_SCRIPT: [&str; 6] = ["matches", "js", "css", "all_frames", "run_at", "world"];
/// Marcas do Rotom Sniper (analise-27-12-extensoes.md): o nome nos textos do manifesto, os arquivos dele e, no código, o
/// nome e o pedido de compra. Nada disso aparece na /hunt 1.0.36 (o Pokémon Rotom, sim: por isso o nome inteiro).
const NOMES_DO_SNIPER: [&str; 2] = ["rotom", "sniper"];
const ARQUIVOS_DO_SNIPER: [&str; 4] = ["cockpit.html", "cockpit.js", "injected.js", "items_db.js"];
const CODIGO_DO_SNIPER: [&[u8]; 2] = [b"rotom sniper", b"market.comprar"];
const DO_SNIPER: &str = "Recusada: esta versão traz marcas do Rotom Sniper, que este app não aceita.";

fn mostrar(texto: &str) -> String {
    texto.chars().filter(|c| !c.is_control()).take(80).collect()
}

/// O manifesto pede só o que a /hunt da loja declara? Ela roda no jogo, onde as contas também fazem login (Google, Discord,
/// Kick e Twitch). Qualquer coisa a mais é recusada, e a versão que estava continua.
fn conferir_manifesto(m: &Js) -> Result<(), String> {
    let texto = |chave: &str| m.get(chave).and_then(Js::as_str).unwrap_or_default();
    if trim(texto("name")) != NOME_DA_HUNT {
        return Err(format!("Recusada: o nome \"{}\" não é o da /hunt for PokeIdle da loja.", mostrar(texto("name"))));
    }
    if ["name", "short_name", "description", "author", "homepage_url", "version_name"].iter().any(|c| NOMES_DO_SNIPER.iter().any(|n| texto(c).to_lowercase().contains(n))) {
        return Err(DO_SNIPER.into());
    }
    if m.get("update_url").and_then(Js::as_str) != Some(LOJA) {
        return Err("Recusada: esta cópia não veio da Chrome Web Store (o endereço de atualização não é o da loja).".into());
    }
    if m.get("manifest_version") != Some(&Js::Num(3.0)) {
        return Err("Recusada: a /hunt da loja é do formato 3 do Chrome.".into());
    }
    for (chave, valor) in m.entradas() {
        if SEM_PERMISSAO.contains(&chave.as_str()) {
            if valor.as_arr().is_some_and(<[Js]>::is_empty) {
                continue;
            }
            let pedidos: Vec<&str> = valor.as_arr().unwrap_or_default().iter().filter_map(Js::as_str).collect();
            return Err(format!("Recusada: esta versão pede {} ({}), e a /hunt da loja não pede nenhuma.", if chave.contains("host") { "acesso a sites" } else { "permissões" }, mostrar(&pedidos.join(", "))));
        }
        if !CAMPOS.contains(&chave.as_str()) {
            return Err(format!("Recusada: esta versão traz \"{}\", que a /hunt da loja não tem.", mostrar(chave)));
        }
    }
    for grupo in m.get("content_scripts").map_or(Some(&[][..]), Js::as_arr).ok_or("Recusada: a lista de scripts não se lê.")? {
        if let Some((chave, _)) = grupo.entradas().iter().find(|(c, _)| !CAMPOS_DO_SCRIPT.contains(&c.as_str())) {
            return Err(format!("Recusada: um grupo de scripts traz \"{}\", que a /hunt da loja não usa.", mostrar(chave)));
        }
        let sites = grupo.get("matches").and_then(Js::as_arr).unwrap_or_default();
        if let Some(fora) = sites.iter().find(|s| s.as_str() != Some(SITE_DO_JOGO)) {
            return Err(format!("Recusada: esta versão pede acesso a {}. Neste app, a /hunt só entra em {SITE_DO_JOGO}.", mostrar(fora.as_str().unwrap_or("?"))));
        }
        if sites.is_empty() {
            return Err("Recusada: um grupo de scripts não diz em que site roda.".into());
        }
        let mundo = grupo.get("world").map_or(Some("ISOLATED"), Js::as_str);
        let quando = grupo.get("run_at").map_or(Some("document_idle"), Js::as_str);
        if !matches!(mundo, Some("ISOLATED" | "MAIN")) || !matches!(quando, Some("document_start" | "document_end" | "document_idle")) {
            return Err("Recusada: um grupo de scripts tem um valor que a /hunt da loja não usa.".into());
        }
    }
    Ok(())
}

/// Algum arquivo da árvore é do Rotom Sniper, pelo nome ou pelo que está escrito nele?
fn do_sniper(relativo: &str, dados: &[u8]) -> bool {
    let nome = relativo.rsplit('/').next().unwrap_or(relativo).to_ascii_lowercase();
    let minusculo = dados.to_ascii_lowercase();
    ARQUIVOS_DO_SNIPER.contains(&nome.as_str()) || CODIGO_DO_SNIPER.iter().any(|m| minusculo.windows(m.len()).any(|w| w == *m))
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
    // A chave e o ID, se o manifesto os trouxer, têm de ser os da /hunt da loja.
    guarda::identity(&manifesto, qual.alvo().store_id, None).map_err(|e| texto(e.into()))?;
    conferir_manifesto(&manifesto)?;
    let (mut cripto, mut soma) = (CriptoReal, String::new());
    for ((relativo, _), arquivo) in lista.iter().zip(&trancas) {
        let mut dados = Vec::new();
        arquivo.take(32 * MIB + 1).read_to_end(&mut dados).map_err(|e| texto(falha(e).into()))?;
        if do_sniper(relativo, &dados) {
            return Err(DO_SNIPER.into());
        }
        soma += &format!("{relativo}\0{}\n", hex(&cripto.sha256(&dados)));
    }
    let versao = manifesto.get("version").and_then(Js::as_str).unwrap_or_default().to_string();
    Ok(Conferida { versao, impressao: hex(&cripto.sha256(soma.as_bytes())), _trancas: trancas })
}

// ---- preparar (fora da fila do app: pode copiar muitos arquivos) ----

/// De onde vem a cópia. Só do navegador: a pasta do ID da loja dentro do perfil é escrita pelo próprio navegador, ao
/// instalar da Chrome Web Store. A pasta escolhida à mão saiu (revisão de 29/12/2026): dela não se sabe a origem, e um pacote
/// qualquer com o nome da /hunt passaria.
pub enum Origem {
    /// A versão mais nova que estiver no Chrome, Edge, Brave, Vivaldi ou Opera, na pasta do ID da loja.
    Navegador,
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
    let Origem::Navegador = origem;
    let achada = copia::find_installed(env, qual.alvo(), ESTILO, disco).into_iter().next();
    let a = achada.ok_or_else(|| format!("Não encontrei {artigo} {titulo} no Chrome, Edge, Brave, Opera ou Vivaldi. Instale pela Chrome Web Store e tente de novo."))?;
    let (pasta, rotulo) = (a.dir, format!("{} ({})", a.navegador, a.perfil));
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
    /// As contas que soltaram a versão anterior para a troca. As que não a recebem de volta recarregam sem ela.
    soltas: [bool; CONTAS],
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

    /// A impressão da cópia conferida agora. None: não há cópia boa.
    fn impressao(&self, qual: Qual) -> Option<&str> {
        match &self.lista[qual as usize].situacao {
            Situacao::Boa(c) => Some(&c.impressao),
            _ => None,
        }
    }

    /// Ligada nesta conta: só com a escolha que a pessoa fez NESTE app, para ESTA cópia. A escolha vale com a impressão gravada
    /// junto (`hunt.impressao`); sem ela (preferências que faltam, estragadas, pela metade, de versões antigas, o padrão de
    /// fábrica, um backup) ou com a de outra cópia, ela está desligada. A impressão só é lida do disco com `hunt.enabled` de
    /// exatamente quatro booleanos (`config::escolha_da_hunt`, o único ponto de leitura); aqui ela só é comparada.
    fn ligada(&self, qual: Qual, i: usize, config: &Value) -> bool {
        let Some(impressao) = self.impressao(qual).filter(|_| self.desligadas.is_none()) else { return false };
        let escolha = &config[qual.chave()];
        self.ligando == Some((qual, i)) || (sim(&escolha["enabled"][i]) && escolha["impressao"].as_str() == Some(impressao))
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

    /// Grava a escolha da pessoa para esta conta, junto com a impressão da cópia conferida agora. Uma escolha feita para outra
    /// cópia não vale para esta: ao gravar a primeira desta, as das outras contas saem.
    fn escolher(&mut self, qual: Qual, i: usize, liga: bool) -> Result<(), String> {
        let impressao = self.extensoes.impressao(qual).map(String::from);
        self.mudar(|c| {
            let escolha = &mut c[qual.chave()];
            if escolha["impressao"].as_str() != impressao.as_deref() {
                escolha["enabled"] = Value::from(vec![false; CONTAS]);
                match impressao {
                    Some(x) => escolha["impressao"] = x.into(),
                    None => drop(escolha.as_object_mut().map(|o| o.remove("impressao"))),
                }
            }
            escolha["enabled"][i] = liga.into();
        })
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

    /// Pedidos `hunt-import`, `hunt-enabled` e `hunt-remove` da tela principal (os do Sniper e `hunt-folder` são proibidos no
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
            "import" => {
                let id = self.adiar();
                let geracao = self.trava.geracao();
                self.extensao(qual).operacao = Some(Operacao { id, geracao, pronta: None, fim: Ok(()), soltas: [false; CONTAS] });
                self.pedir(Efeito::PrepararExtensao { operacao: id, qual });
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
            "enabled" => {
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
                    self.escolher(qual, i, liga)?;
                    self.acertar_conta(i, None, true);
                }
                if liga && matches!(self.extensao(qual).situacao, Situacao::Recusada { .. }) {
                    self.extensoes.ligando = None;
                    self.pedir(Efeito::Publicar);
                    return Err(self.extensao(qual).mensagem.clone());
                }
            }
            // A pasta escolhida à mão saiu (o catálogo já recusa `hunt-folder`).
            _ => return Err(crate::catalogo::PROIBIDO.into()),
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
                let gravou = self.escolher(qual, i, ligou);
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
        let soltas = self.extensao(qual).carregada;
        if let Some(o) = &mut self.extensao(qual).operacao {
            o.pronta = Some(pronta);
            o.soltas = soltas;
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
        let outra = anterior.as_ref().is_none_or(|a| !a.impressoes.contains(&impressao));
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
            // Outra cópia (até só um comentário diferente) não herda a escolha da anterior: volta desligada em todas. A escolha
            // gravada também não valeria, porque é da impressão anterior.
            if outra {
                self.desarmar(qual);
            }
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
        let soltas = self.extensao(qual).operacao.as_ref().map_or([false; CONTAS], |o| o.soltas);
        for i in 0..CONTAS {
            if !self.contas[i].aberta {
                continue;
            }
            if self.extensoes.ligada(qual, i, &self.config) {
                self.acertar_conta(i, None, true);
            } else if soltas[i] {
                // O que a versão anterior pôs na página só sai com ela recarregada.
                self.recarregar(i, false);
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

    /// O app pode cair entre as duas gravações da troca: a antiga e a nova precisam valer enquanto isso.
    #[test]
    fn durante_a_troca_valem_as_duas() {
        let a = |v: &str, i: &str| Aprovada { versao: v.into(), impressoes: vec![i.into()] };
        let d = a("2.0", "nova").durante_a_troca(Some(&a("1.0", "antiga")));
        assert_eq!((d.versao.as_str(), d.impressoes), ("2.0", vec!["nova".to_string(), "antiga".into()]));
        assert_eq!(a("2.0", "nova").durante_a_troca(None).impressoes, ["nova"]);
    }

    /// O manifesto da /hunt 1.0.36 da loja, como o navegador o deixa instalado (com o `key` dela).
    fn da_loja() -> String {
        r#""update_url":"https://clients2.google.com/service/update2/crx","manifest_version":3,"name":"/hunt for PokeIdle","version":"1.0.36","description":"Mostra onde caçar.","icons":{"16":"icons/icon-16.png"},"content_scripts":[{"matches":["https://pokeidle.io/*"],"js":["src/boot.js"],"all_frames":true,"run_at":"document_start","world":"MAIN"},{"matches":["https://pokeidle.io/*"],"css":["src/ui.css"],"all_frames":true,"run_at":"document_start"},{"matches":["https://pokeidle.io/*"],"js":["src/medidas-ponte.js"],"all_frames":true,"run_at":"document_idle"}]"#.into()
    }

    #[test]
    fn so_passa_o_que_a_hunt_da_loja_declara() {
        let ver = |campos: &str| conferir_manifesto(&Js::parse(&format!("{{{campos}}}")).unwrap());
        ver(&da_loja()).unwrap();
        for vazio in [r#""permissions":[]"#, r#""host_permissions":[]"#, r#""key":"x""#, r#""short_name":"/hunt""#] {
            ver(&format!("{},{vazio}", da_loja())).unwrap();
        }
        let sem_loja = da_loja().replace(r#""update_url":"https://clients2.google.com/service/update2/crx","#, "");
        let ruins = [
            r#""permissions":["storage"]"#, r#""permissions":["storage","tabs"]"#, r#""optional_permissions":["cookies"]"#, r#""host_permissions":["https://pokeidle.io/*"]"#,
            r#""optional_host_permissions":["https://example.org/*"]"#, r#""permissions":["<all_urls>"]"#, r#""background":{"service_worker":"a.js"}"#,
            r#""web_accessible_resources":[{"resources":["a.js"],"matches":["https://pokeidle.io/*"]}]"#, r#""externally_connectable":{"matches":["https://pokeidle.io/*"]}"#,
            r#""action":{}"#, r#""options_page":"a.html""#, r#""chrome_url_overrides":{}"#, r#""devtools_page":"a.html""#, r#""content_security_policy":{}"#,
            r#""declarative_net_request":{}"#, r#""side_panel":{}"#, r#""commands":{}"#, r#""oauth2":{}"#, r#""sandbox":{}"#,
        ];
        for ruim in ruins {
            assert!(ver(&format!("{},{ruim}", da_loja())).unwrap_err().starts_with("Recusada: "), "{ruim}");
        }
        let trocas = [
            (r#""name":"/hunt for PokeIdle""#, r#""name":"hunt for Poke Idle""#),
            (r#""description":"Mostra onde caçar.""#, r#""description":"Rotom Sniper - Assistente""#),
            (r#""manifest_version":3"#, r#""manifest_version":2"#),
            (r#""https://clients2.google.com/service/update2/crx""#, r#""https://example.org/crx""#),
            (r#""matches":["https://pokeidle.io/*"],"css""#, r#""matches":["https://*.pokeidle.io/*"],"css""#),
            (r#""matches":["https://pokeidle.io/*"],"css""#, r#""matches":["https://pokeidle.io/*","https://accounts.google.com/*"],"css""#),
            (r#""matches":["https://pokeidle.io/*"],"css""#, r#""matches":[],"css""#),
            (r#""matches":["https://pokeidle.io/*"],"css""#, r#""matches":["https://pokeidle.io/*"],"match_origin_as_fallback":true,"css""#),
            (r#""world":"MAIN""#, r#""world":"OUTRO""#),
        ];
        for (de, para) in trocas {
            let x = da_loja().replacen(de, para, 1);
            assert_ne!(x, da_loja(), "{para}");
            assert!(ver(&x).is_err_and(|e| e.starts_with("Recusada: ")), "{para}");
        }
        assert!(ver(&sem_loja).unwrap_err().contains("Chrome Web Store"));
        let sem_scripts = da_loja().split(r#","content_scripts""#).next().unwrap().to_string();
        ver(&sem_scripts).unwrap();
        assert!(ver(&format!(r#"{sem_scripts},"content_scripts":"x""#)).unwrap_err().starts_with("Recusada: "));
    }

    #[test]
    fn marcas_do_sniper_nos_arquivos() {
        for (nome, dados) in [("injected.js", ""), ("x/Cockpit.HTML", ""), ("items_db.js", ""), ("src/a.js", "ws.send({t:'market.comprar'})"), ("src/a.js", "// ROTOM SNIPER")] {
            assert!(do_sniper(nome, dados.as_bytes()), "{nome}");
        }
        // O Pokémon Rotom e as palavras comuns da /hunt não contam.
        for (nome, dados) in [("src/ritmo.js", r#"{"wash_rotom_sinnoh":"ELECTRIC"}"#), ("src/ui.js", "Os Shiny que os jogadores querem comprar"), ("src/game.js", "Heat Rotom")] {
            assert!(!do_sniper(nome, dados.as_bytes()), "{nome}");
        }
    }
}
