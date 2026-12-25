//! Porta da cópia e validação de arquivos de `src/rotom-sniper.js`: achar a extensão instalada nos
//! navegadores, conferir, copiar para a pasta do app e trocar a versão. Sessões, janelas e cockpit
//! (Electron) ficaram de fora.
//!
//! Troca: `<destino>.novo` recebe a cópia conferida, o destino vira `<destino>.antigo` e o novo toma o
//! lugar. DIFERENTE do original (decisão do Yuri): se uma troca interrompida deixou em `.antigo` a única
//! cópia boa, esta versão não a apaga; recusa com [`Erro::CopiaGuardada`] e não a recupera sozinha.
use crate::caminho::Estilo;
use crate::extension_check::{self as guarda, Disco, FalhaDisco, Tipo};
use registro::js::{espaco, trim, Js};

pub const STORE_ID: &str = "olccbpdjdkbfgondiiaicmlifhbcggmk";
/// Regras e radar. Compras, logs e saldos ficam em cada conta.
pub const RULE_KEYS: [&str; 2] = ["rotom_sniper_rules", "rotom_sniper_config"];
const NAVEGADORES: [(&str, &str, &str); 6] = [
    ("Google Chrome", "LOCALAPPDATA", "Google/Chrome/User Data"),
    ("Microsoft Edge", "LOCALAPPDATA", "Microsoft/Edge/User Data"),
    ("Brave", "LOCALAPPDATA", "BraveSoftware/Brave-Browser/User Data"),
    ("Vivaldi", "LOCALAPPDATA", "Vivaldi/User Data"),
    ("Opera", "APPDATA", "Opera Software/Opera Stable"),
    ("Opera GX", "APPDATA", "Opera Software/Opera GX Stable"),
];

/// Escrita no disco. Nenhuma operação segue links: apagar um link apaga só o link.
pub trait DiscoEscrita: Disco {
    /// Cria a pasta e as que faltarem acima dela.
    fn criar_pasta(&mut self, pasta: &str) -> Result<(), FalhaDisco>;
    /// Apaga arquivo ou árvore; o que não existe não é erro.
    fn remover_tudo(&mut self, caminho: &str) -> Result<(), FalhaDisco>;
    fn renomear(&mut self, de: &str, para: &str) -> Result<(), FalhaDisco>;
    fn copiar_arquivo(&mut self, de: &str, para: &str) -> Result<(), FalhaDisco>;
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Erro {
    Extensao(guarda::Erro),
    Nome,
    VersaoDaPasta,
    PastaDoApp,
    ManifestoMudou,
    /// A única cópia boa está em `<destino>.antigo`. Nada foi apagado.
    CopiaGuardada,
}

impl From<guarda::Erro> for Erro {
    fn from(e: guarda::Erro) -> Erro {
        Erro::Extensao(e)
    }
}

impl From<FalhaDisco> for Erro {
    fn from(e: FalhaDisco) -> Erro {
        Erro::Extensao(e.into())
    }
}

/// Aviso para a tela, sem caminho completo (a pasta fica dentro da pasta do usuário).
pub const AVISO_COPIA_GUARDADA: &str = "A versão anterior desta extensão ficou guardada na pasta de segurança (nome terminado em .antigo) e nada foi apagado. O app não a recupera sozinho: confira essa pasta antes de importar de novo.";

impl std::fmt::Display for Erro {
    fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        match self {
            Erro::Extensao(e) => e.fmt(f),
            Erro::Nome => f.write_str("Nome de extensão inesperado."),
            Erro::VersaoDaPasta => f.write_str("Versão divergente da pasta."),
            Erro::PastaDoApp => f.write_str("Escolha uma pasta externa ao app."),
            Erro::ManifestoMudou => f.write_str("Manifesto alterado durante a cópia."),
            Erro::CopiaGuardada => f.write_str(AVISO_COPIA_GUARDADA),
        }
    }
}

/// `parseInt(n, 10) || 0`.
fn inteiro(t: &str) -> f64 {
    let t = t.trim_start_matches(espaco);
    let (sinal, t) = match t.as_bytes().first() {
        Some(b'-') => (-1.0, &t[1..]),
        Some(b'+') => (1.0, &t[1..]),
        _ => (1.0, t),
    };
    let fim = t.bytes().position(|b| !b.is_ascii_digit()).unwrap_or(t.len());
    sinal * t[..fim].parse::<f64>().unwrap_or(0.0)
}

/// `compareVersions(a, b)`: 1, 0 ou -1.
pub fn compare_versions(a: &str, b: &str) -> i32 {
    let (a, b): (Vec<f64>, Vec<f64>) = (a.split('.').map(inteiro).collect(), b.split('.').map(inteiro).collect());
    for i in 0..a.len().max(b.len()) {
        let (x, y) = (a.get(i).unwrap_or(&0.0), b.get(i).unwrap_or(&0.0));
        if x != y {
            return if x > y { 1 } else { -1 };
        }
    }
    0
}

/// O nome, consumido pedaço a pedaço, sem diferenciar maiúsculas do ASCII.
struct Nome<'a>(&'a str);

impl Nome<'_> {
    fn texto(&mut self, t: &str) -> bool {
        let ok = self.0.get(..t.len()).is_some_and(|p| p.eq_ignore_ascii_case(t));
        if ok {
            self.0 = &self.0[t.len()..];
        }
        ok
    }
    fn um_de(&mut self, letras: &[char]) -> bool {
        let resto = self.0.strip_prefix(letras);
        self.0 = resto.unwrap_or(self.0);
        resto.is_some()
    }
    fn espacos(&mut self) -> bool {
        let antes = self.0.len();
        self.0 = self.0.trim_start_matches(espaco);
        self.0.len() < antes
    }
}

fn nome(manifesto: &Js) -> &str {
    trim(manifesto.get("name").and_then(Js::as_str).unwrap_or(""))
}

/// `/^rotom\s+sniper(?:\s*[-–—]\s*assistente\s+pok[eé]idle)?$/i`.
pub fn is_rotom(manifesto: &Js) -> bool {
    let mut n = Nome(nome(manifesto));
    if !(n.texto("rotom") && n.espacos() && n.texto("sniper")) {
        return false;
    }
    if n.0.is_empty() {
        return true;
    }
    n.espacos();
    let traco = n.um_de(&['-', '–', '—']);
    n.espacos();
    traco && n.texto("assistente") && n.espacos() && n.texto("pok") && n.um_de(&['e', 'E', 'é', 'É']) && n.texto("idle") && n.0.is_empty()
}

/// `/^\/?hunt\s+for\s+poke\s*idle$/i`. Sem ID conhecido da Web Store para a /hunt.
pub fn is_hunt(manifesto: &Js) -> bool {
    let mut n = Nome(nome(manifesto));
    n.um_de(&['/']);
    if !(n.texto("hunt") && n.espacos() && n.texto("for") && n.espacos() && n.texto("poke")) {
        return false;
    }
    n.espacos();
    n.texto("idle") && n.0.is_empty()
}

/// Qual extensão se procura: ID da loja (se conhecido) e nome, os dois juntos.
#[derive(Clone, Copy)]
pub struct Alvo<'a> {
    pub store_id: Option<&'a str>,
    pub nome: fn(&Js) -> bool,
}

pub const ROTOM: Alvo = Alvo { store_id: Some(STORE_ID), nome: is_rotom };
pub const HUNT: Alvo = Alvo { store_id: None, nome: is_hunt };

/// `verifySource`: em pasta de navegador, o ID e a versão da pasta também têm de bater.
fn conferir_origem(dir: &str, manifesto: &Js, alvo: Alvo, do_navegador: bool, estilo: Estilo) -> Result<(), Erro> {
    if !(alvo.nome)(manifesto) {
        return Err(Erro::Nome);
    }
    let dir = estilo.resolver(dir).ok_or(guarda::Erro::Invalida)?;
    let acima = estilo.pasta(&dir).ok_or(guarda::Erro::Invalida)?;
    let mut id = None;
    if do_navegador || estilo.pasta(&acima).is_some_and(|p| estilo.nome(&p).to_lowercase() == "extensions") {
        id = Some(estilo.nome(&acima));
        // `replace(/_\d+$/, '')`
        let pasta = estilo.nome(&dir);
        let versao = match pasta.rsplit_once('_') {
            Some((antes, n)) if !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit()) => antes,
            _ => pasta,
        };
        if Some(versao) != manifesto.get("version").and_then(Js::as_str) {
            return Err(Erro::VersaoDaPasta);
        }
    }
    Ok(guarda::identity(manifesto, alvo.store_id, id)?)
}

/// Pastas de verdade dentro de `dir`; qualquer problema é "nenhuma".
fn pastas(dir: &str, estilo: Estilo, disco: &mut dyn Disco) -> Vec<String> {
    if guarda::directory(dir, estilo, disco).is_err() {
        return Vec::new();
    }
    let nomes = disco.listar(dir).unwrap_or_default();
    nomes
        .into_iter()
        .filter(|n| estilo.juntar(dir, &[n]).is_some_and(|p| disco.estado(&p).is_ok_and(|e| e.tipo == Tipo::Pasta)))
        .collect()
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Achada {
    pub navegador: &'static str,
    pub perfil: String,
    pub dir: String,
    pub versao: String,
    pub nome: String,
}

/// `findInstalled(...)`: da versão mais nova para a mais antiga.
pub fn find_installed(env: &dyn Fn(&str) -> Option<String>, alvo: Alvo, estilo: Estilo, disco: &mut dyn Disco) -> Vec<Achada> {
    let mut achadas = Vec::new();
    for (navegador, base, relativo) in NAVEGADORES {
        let Some(raiz) = env(base).and_then(|b| estilo.juntar(&b, &[relativo])) else { continue };
        // Opera guarda as extensões na raiz do perfil; os outros, em Default, Profile 1…
        let perfis = std::iter::once(String::new()).chain(pastas(&raiz, estilo, disco)).collect::<Vec<_>>();
        for perfil in perfis {
            let Some(extensoes) = estilo.juntar(&raiz, &[&perfil, "Extensions"]) else { continue };
            for id in pastas(&extensoes, estilo, disco) {
                if alvo.store_id.is_some_and(|s| s != id) {
                    continue;
                }
                let Some(da_extensao) = estilo.juntar(&extensoes, &[&id]) else { continue };
                for versao in pastas(&da_extensao, estilo, disco) {
                    let Some(dir) = estilo.juntar(&da_extensao, &[&versao]) else { continue };
                    let Ok(m) = guarda::read(&dir, estilo, disco) else { continue };
                    if conferir_origem(&dir, &m, alvo, true, estilo).is_err() {
                        continue;
                    }
                    let campo = |k: &str| m.get(k).and_then(Js::as_str).unwrap_or("").to_string();
                    let perfil = if perfil.is_empty() { "Padrão".into() } else { perfil.clone() };
                    achadas.push(Achada { navegador, perfil, dir, versao: campo("version"), nome: campo("name") });
                }
            }
        }
    }
    achadas.sort_by(|a, b| compare_versions(&b.versao, &a.versao).cmp(&0));
    achadas
}

/// O que há numa pasta do app.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Copia {
    Ausente,
    Boa,
    Ruim,
    /// O disco não deixou conferir: tratada como se pudesse ser boa.
    Duvida,
}

fn avaliar(dir: &str, estilo: Estilo, disco: &mut dyn Disco) -> Copia {
    match disco.estado(dir) {
        Err(FalhaDisco::NaoExiste) => return Copia::Ausente,
        Err(FalhaDisco::Outra) => return Copia::Duvida,
        Ok(_) => {}
    }
    match guarda::read(dir, estilo, disco).and_then(|_| guarda::inspect_tree(dir, estilo, disco)) {
        Ok(()) => Copia::Boa,
        Err(guarda::Erro::Disco(FalhaDisco::Outra)) => Copia::Duvida,
        Err(_) => Copia::Ruim,
    }
}

/// A única cópia boa está em `<destino>.antigo`? Chamar também ao abrir o app, para mostrar
/// [`AVISO_COPIA_GUARDADA`]. Só lê o disco.
pub fn copia_guardada(destino: &str, estilo: Estilo, disco: &mut dyn Disco) -> bool {
    matches!(avaliar(&format!("{destino}.antigo"), estilo, disco), Copia::Boa | Copia::Duvida) && avaliar(destino, estilo, disco) != Copia::Boa
}

/// Cópia pronta em `<destino>.novo`, à espera da troca (o app descarrega as contas no meio).
#[derive(Debug)]
pub struct Preparada {
    destino: String,
    pub manifesto: Js,
}

/// `prepareExtension(...)`: confere a origem e monta a cópia limpa, sem tocar na versão instalada.
pub fn prepare_extension(origem: &str, destino: &str, alvo: Alvo, estilo: Estilo, disco: &mut dyn DiscoEscrita) -> Result<Preparada, Erro> {
    let manifesto = guarda::read(origem, estilo, disco)?;
    conferir_origem(origem, &manifesto, alvo, false, estilo)?;
    guarda::inspect_tree(origem, estilo, disco)?;
    let origem = estilo.resolver(origem).ok_or(guarda::Erro::Invalida)?;
    let destino = estilo.resolver(destino).ok_or(guarda::Erro::Invalida)?;
    let (novo, antigo) = (format!("{destino}.novo"), format!("{destino}.antigo"));
    // Nunca usar o próprio destino, a área de troca ou seus ancestrais como fonte.
    for alvo in [&destino, &novo, &antigo] {
        let [a, b] = [&origem, alvo].map(|p| p.trim_end_matches(estilo.separador()).to_lowercase() + &estilo.separador().to_string());
        if a.starts_with(&b) || b.starts_with(&a) {
            return Err(Erro::PastaDoApp);
        }
    }
    let acima = estilo.pasta(&destino).ok_or(guarda::Erro::Invalida)?;
    disco.criar_pasta(&acima)?;
    guarda::directory(&acima, estilo, disco)?;
    if copia_guardada(&destino, estilo, disco) {
        return Err(Erro::CopiaGuardada);
    }
    disco.remover_tudo(&novo)?;
    copiar(&origem, &novo, true, estilo, disco)?;
    guarda::inspect_tree(&novo, estilo, disco)?;
    if guarda::read(&novo, estilo, disco)?.stringify() != manifesto.stringify() {
        return Err(Erro::ManifestoMudou);
    }
    Ok(Preparada { destino, manifesto })
}

/// O Chromium recusa extensão descompactada com item na raiz começando por "_" (como o `_metadata`
/// da Web Store), exceto `_locales`.
fn copiar(de: &str, para: &str, raiz: bool, estilo: Estilo, disco: &mut dyn DiscoEscrita) -> Result<(), Erro> {
    disco.criar_pasta(para)?;
    for nome in disco.listar(de)? {
        if raiz && nome.starts_with('_') && nome != "_locales" {
            continue;
        }
        let a = estilo.juntar(de, &[&nome]).ok_or(guarda::Erro::Invalida)?;
        let b = estilo.juntar(para, &[&nome]).ok_or(guarda::Erro::Invalida)?;
        match disco.estado(&a)?.tipo {
            Tipo::Pasta => copiar(&a, &b, false, estilo, disco)?,
            Tipo::Arquivo => disco.copiar_arquivo(&a, &b)?,
            // Trocado depois da conferência.
            _ => return Err(guarda::Erro::Invalida.into()),
        }
    }
    Ok(())
}

impl Preparada {
    /// Troca a versão instalada pela preparada. Em qualquer falha, a versão que era boa continua no
    /// disco: no destino ou, se não deu para devolvê-la, em `.antigo` ([`Erro::CopiaGuardada`]).
    pub fn efetivar(self, estilo: Estilo, disco: &mut dyn DiscoEscrita) -> Result<Js, Erro> {
        let destino = self.destino;
        let (novo, antigo) = (format!("{destino}.novo"), format!("{destino}.antigo"));
        // Entre preparar e trocar passa tempo: a cópia nova ainda está inteira, e ainda é a mesma?
        let mesma = guarda::read(&novo, estilo, disco).is_ok_and(|m| m.stringify() == self.manifesto.stringify());
        if !mesma || avaliar(&novo, estilo, disco) != Copia::Boa {
            return Err(Erro::ManifestoMudou);
        }
        if copia_guardada(&destino, estilo, disco) {
            return Err(Erro::CopiaGuardada);
        }
        let existe = |disco: &mut dyn DiscoEscrita, p: &str| disco.estado(p) != Err(FalhaDisco::NaoExiste);
        disco.remover_tudo(&antigo)?;
        if existe(disco, &destino) {
            disco.renomear(&destino, &antigo)?;
        }
        if let Err(falha) = disco.renomear(&novo, &destino) {
            let devolvida = !existe(disco, &antigo) || disco.renomear(&antigo, &destino).is_ok();
            let guardada = !devolvida && copia_guardada(&destino, estilo, disco);
            return Err(if guardada { Erro::CopiaGuardada } else { falha.into() });
        }
        // Só apagar a anterior com a nova conferida no lugar.
        if copia_guardada(&destino, estilo, disco) {
            return Err(Erro::CopiaGuardada);
        }
        disco.remover_tudo(&antigo)?;
        Ok(self.manifesto)
    }
}

/// `copyExtension(...)`.
pub fn copy_extension(origem: &str, destino: &str, alvo: Alvo, estilo: Estilo, disco: &mut dyn DiscoEscrita) -> Result<Js, Erro> {
    prepare_extension(origem, destino, alvo, estilo, disco)?.efetivar(estilo, disco)
}

/// `cockpitPage(dir, manifest)`: `cockpit.html`, ou o popup/opções de uma versão que mude o nome.
pub fn cockpit_page(dir: &str, manifesto: &Js, estilo: Estilo, disco: &mut dyn Disco) -> Option<String> {
    if estilo.juntar(dir, &["cockpit.html"]).is_some_and(|p| disco.estado(&p).is_ok()) {
        return Some("cockpit.html".into());
    }
    let de = |a: &str, b: &str| manifesto.get(a).and_then(|v| v.get(b));
    [de("action", "default_popup"), de("browser_action", "default_popup"), de("side_panel", "default_path"), de("options_ui", "page"), manifesto.get("options_page")]
        .into_iter()
        .flatten()
        .filter_map(Js::as_str)
        .find(|p| guarda::local(p))
        .map(String::from)
}

/// `rulesForCopy(data)`: as regras copiadas começam sem compras; o limite vale para cada conta.
pub fn rules_for_copy(dados: &Js) -> Js {
    let mut copia = Js::Obj(Vec::new());
    if let Some(Js::Arr(regras)) = dados.get(RULE_KEYS[0]) {
        let zeradas = regras.iter().map(|r| {
            let mut r = Js::espalhar(Some(r));
            r.set("totalBought", Js::Num(0.0));
            r
        });
        copia.set(RULE_KEYS[0], Js::Arr(zeradas.collect()));
    }
    if let Some(c @ (Js::Obj(_) | Js::Arr(_))) = dados.get(RULE_KEYS[1]) {
        copia.set(RULE_KEYS[1], c.clone());
    }
    copia
}
