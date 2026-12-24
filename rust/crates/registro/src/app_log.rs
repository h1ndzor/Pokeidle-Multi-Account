//! Porta de `src/app-log.js`. As expressões regulares do original foram reescritas à mão
//! (sem dependência nova); a paridade é conferida por casos sorteados em `tests/`.
//! Disco, relógio, fuso e carimbo entram por parâmetro.
use crate::js::{self, comprimento, cortar, espaco, Js};
use crate::tempo;
use std::path::{Path, PathBuf};

const OCULTO: &str = "<oculto>";
pub const MAX_MENSAGEM: usize = 500;
const MAX_ORIGEM: usize = 20;
pub const MAX_MEMORIA: usize = 200;
const MAX_GUARDADA: usize = 2000;
const MAX_ENTRADA: usize = 4000;

fn palavra(c: char) -> bool {
    c.is_ascii_alphanumeric() || c == '_'
}

/// `\b` antes da posição `p`.
fn fronteira(t: &[char], p: usize) -> bool {
    let antes = p > 0 && palavra(t[p - 1]);
    let depois = p < t.len() && palavra(t[p]);
    antes != depois
}

/// Fim da sequência máxima de caracteres aceitos a partir de `p`.
fn corrida(t: &[char], mut p: usize, aceita: impl Fn(char) -> bool) -> usize {
    while p < t.len() && aceita(t[p]) {
        p += 1;
    }
    p
}

/// `literal` (ASCII minúsculo) em `p`, sem diferenciar maiúsculas; devolve o fim.
fn literal(t: &[char], p: usize, texto: &str) -> Option<usize> {
    let mut i = p;
    for c in texto.chars() {
        if t.get(i)?.to_ascii_lowercase() != c {
            return None;
        }
        i += 1;
    }
    Some(i)
}

/// `String.prototype.replace` com expressão global: `casar` devolve o fim da ocorrência que
/// começa em `p` e o texto que entra no lugar.
fn substituir(t: &[char], casar: impl Fn(&[char], usize) -> Option<(usize, String)>) -> Vec<char> {
    let mut saida = Vec::with_capacity(t.len());
    let mut p = 0;
    while p < t.len() {
        match casar(t, p) {
            Some((fim, novo)) if fim > p => {
                saida.extend(novo.chars());
                p = fim;
            }
            _ => {
                saida.push(t[p]);
                p += 1;
            }
        }
    }
    saida
}

fn parte(t: &[char]) -> String {
    t.iter().collect()
}

fn invisivel(c: char) -> bool {
    matches!(c, '\u{ad}' | '\u{61c}' | '\u{180e}' | '\u{200b}'..='\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2060}'..='\u{206f}' | '\u{feff}')
}

fn controle(c: char) -> bool {
    matches!(c, '\u{0}'..='\u{1f}' | '\u{7f}'..='\u{9f}' | '\u{2028}' | '\u{2029}')
}

fn esquema(c: char) -> bool {
    c.is_ascii_alphanumeric() || matches!(c, '+' | '.' | '-')
}

/// Separa da ponta do endereço a pontuação da frase.
fn dividir_url(url: &[char]) -> usize {
    // Contagens mantidas enquanto a ponta recua (mesmo resultado do original, sem custo quadrático).
    let pares = [('(', ')'), ('[', ']'), ('{', '}')];
    let mut contas = [(0usize, 0usize); 3];
    for c in url {
        for (i, (abre, fecha)) in pares.iter().enumerate() {
            contas[i].0 += usize::from(c == abre);
            contas[i].1 += usize::from(c == fecha);
        }
    }
    let mut fim = url.len();
    while fim > 0 {
        let c = url[fim - 1];
        let fecha = pares.iter().position(|(_, f)| *f == c);
        let sai = ".,;:!?".contains(c) || fecha.is_some_and(|i| contas[i].1 > contas[i].0);
        if !sai {
            break;
        }
        if let Some(i) = fecha {
            contas[i].1 -= 1;
        }
        fim -= 1;
    }
    fim
}

/// Só esquema e servidor; nunca preserva segmentos.
fn url_curta(url: &[char]) -> String {
    let fim = url.iter().position(|c| matches!(c, '?' | '#')).unwrap_or(url.len());
    let base = &url[..fim];
    if !base.first().is_some_and(char::is_ascii_alphabetic) {
        return OCULTO.into();
    }
    let p = corrida(base, 1, esquema);
    let Some(host) = literal(base, p, "://") else { return OCULTO.into() };
    let fim_host = corrida(base, host, |c| c != '/');
    let autoridade = &base[host..fim_host];
    let depois_arroba = autoridade.iter().rposition(|c| *c == '@').map_or(0, |i| i + 1);
    parte(&base[..host]) + &parte(&autoridade[depois_arroba..])
}

fn trocar_urls(t: &[char]) -> Vec<char> {
    let resto = |c: char| !(espaco(c) || matches!(c, '<' | '>' | '"' | '\'' | '\u{60}' | '\\' | '\u{0}'..='\u{1f}'));
    substituir(t, |t, p| {
        if !t[p].is_ascii_alphabetic() || !fronteira(t, p) {
            return None;
        }
        let depois = literal(t, corrida(t, p + 1, esquema), "://")?;
        let fim = corrida(t, depois, resto);
        if fim == depois {
            return None;
        }
        let url = &t[p..fim];
        let nucleo = dividir_url(url);
        Some((fim, url_curta(&url[..nucleo]) + &parte(&url[nucleo..])))
    })
}

fn trocar_cabecalhos(t: &[char]) -> Vec<char> {
    substituir(t, |t, p| {
        if !fronteira(t, p) {
            return None;
        }
        for nome in ["set-cookie", "cookie", "authorization"] {
            let Some(fim_nome) = literal(t, p, nome) else { continue };
            let sinal = corrida(t, fim_nome, espaco);
            if matches!(t.get(sinal), Some(':' | '=')) {
                // Os controles (inclusive quebras de linha) já viraram espaço: `.*` vai até o fim.
                return Some((t.len(), parte(&t[p..fim_nome]) + ": " + OCULTO));
            }
        }
        None
    })
}

fn trocar_esquemas_de_acesso(t: &[char]) -> Vec<char> {
    let valor = |c: char| c.is_ascii_alphanumeric() || "+/=._~-".contains(c);
    substituir(t, |t, p| {
        if !fronteira(t, p) {
            return None;
        }
        for nome in ["bearer", "basic"] {
            let Some(fim_nome) = literal(t, p, nome) else { continue };
            let inicio = corrida(t, fim_nome, espaco);
            let fim = corrida(t, inicio, valor);
            if inicio > fim_nome && fim - inicio >= 8 {
                return Some((fim, parte(&t[p..fim_nome]) + " " + OCULTO));
            }
        }
        None
    })
}

fn trocar_cifrados(t: &[char]) -> Vec<char> {
    substituir(t, |t, p| {
        if !fronteira(t, p) || t.get(p..p + 4) != Some(&['e', 'n', 'c', ':'][..]) {
            return None;
        }
        let fim = corrida(t, p + 4, |c| c.is_ascii_alphanumeric() || matches!(c, '+' | '/' | '='));
        (fim > p + 4).then(|| (fim, format!("enc:{OCULTO}")))
    })
}

const PALAVRAS_SECRETAS: [&str; 12] = ["token", "key", "secret", "senha", "password", "passwd", "pwd", "session", "sid", "sig", "jwt", "auth"];

/// Fim de `("?\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s&,;"']+)` a partir do fim do nome:
/// devolve (início do valor, fim do valor).
fn valor_secreto(t: &[char], nome: usize) -> Option<(usize, usize)> {
    let mut i = nome;
    if t.get(i) == Some(&'"') {
        i += 1;
    }
    i = corrida(t, i, espaco);
    if !matches!(t.get(i), Some(':' | '=')) {
        return None;
    }
    let inicio = corrida(t, i + 1, espaco);
    let primeiro = *t.get(inicio)?;
    if primeiro == '"' || primeiro == '\'' {
        let fecha = t[inicio + 1..].iter().position(|c| *c == primeiro)?;
        return Some((inicio, inicio + fecha + 2));
    }
    let fim = corrida(t, inicio, |c| !(espaco(c) || matches!(c, '&' | ',' | ';' | '"' | '\'')));
    (fim > inicio).then_some((inicio, fim))
}

fn trocar_segredos(t: &[char]) -> Vec<char> {
    let nome = |c: char| palavra(c) || c == '.' || c == '-';
    // Para cada posição: fim da sequência de nome e última posição em que começa uma palavra-chave.
    let n = t.len();
    let mut fim_nome = vec![0usize; n + 1];
    fim_nome[n] = n;
    for i in (0..n).rev() {
        fim_nome[i] = if nome(t[i]) { fim_nome[i + 1] } else { i };
    }
    let mut proxima_chave = vec![usize::MAX; n + 1];
    for i in (0..n).rev() {
        let aqui = PALAVRAS_SECRETAS.iter().any(|k| literal(t, i, k).is_some());
        proxima_chave[i] = if aqui { i } else { proxima_chave[i + 1] };
    }
    substituir(t, |t, p| {
        let fim = fim_nome[p];
        if fim == p || !fronteira(t, p) || proxima_chave[p] >= fim {
            return None;
        }
        let (inicio, fim_valor) = valor_secreto(t, fim)?;
        Some((fim_valor, parte(&t[p..inicio]) + OCULTO))
    })
}

fn trocar_emails(t: &[char]) -> Vec<char> {
    let local = |c: char| palavra(c) || matches!(c, '.' | '+' | '-');
    let rotulo = |c: char| palavra(c) || c == '-';
    substituir(t, |t, p| {
        if !local(t[p]) {
            return None;
        }
        let arroba = corrida(t, p, local);
        if t.get(arroba) != Some(&'@') {
            return None;
        }
        let mut fim = corrida(t, arroba + 1, rotulo);
        if fim == arroba + 1 {
            return None;
        }
        let mut pontos = 0;
        while t.get(fim) == Some(&'.') {
            let proximo = corrida(t, fim + 1, rotulo);
            if proximo == fim + 1 {
                break;
            }
            fim = proximo;
            pontos += 1;
        }
        (pontos > 0).then(|| (fim, "<e-mail>".into()))
    })
}

fn trocar_pastas(t: &[char]) -> Vec<char> {
    let barra = |c: char| c == '\\' || c == '/';
    let nome = |c: char| !matches!(c, '\\' | '/' | '<' | '>' | '"' | '|' | '?' | '*' | '\u{0}'..='\u{1f}');
    substituir(t, |t, p| {
        if !t[p].is_ascii_alphabetic() || t.get(p + 1) != Some(&':') || !t.get(p + 2).copied().is_some_and(barra) {
            return None;
        }
        let depois = literal(t, p + 3, "users")?;
        if !t.get(depois).copied().is_some_and(barra) {
            return None;
        }
        let fim = corrida(t, depois + 1, nome);
        if fim == depois + 1 {
            return None;
        }
        match t.get(fim) {
            Some(&c) if barra(c) => Some((fim + 1, format!("<usuario>{c}"))),
            _ => Some((fim, "<usuario>".into())),
        }
    })
}

fn parece_segredo(t: &[char]) -> bool {
    let constante = t.iter().all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || *c == '_') && t.contains(&'_');
    !constante && (t.iter().any(char::is_ascii_digit) || (t.len() >= 32 && !t.contains(&'/')))
}

fn trocar_longos(t: &[char]) -> Vec<char> {
    let longo = |c: char| c.is_ascii_alphanumeric() || matches!(c, '+' | '/' | '_' | '=' | '-');
    let mut saida = Vec::with_capacity(t.len());
    let mut p = 0;
    while p < t.len() {
        let fim = corrida(t, p, longo);
        if fim == p {
            saida.push(t[p]);
            p += 1;
            continue;
        }
        if fim - p >= 20 && parece_segredo(&t[p..fim]) {
            saida.extend(OCULTO.chars());
        } else {
            saida.extend_from_slice(&t[p..fim]);
        }
        p = fim;
    }
    saida
}

/// `sanitize(text, limit)`: tira do texto o que identifica a pessoa ou dá acesso às contas.
pub fn sanitize_ate(texto: &str, limite: usize) -> String {
    let mut t: Vec<char> = texto.chars().take(MAX_ENTRADA + 1).collect();
    if t.len() > MAX_ENTRADA {
        t.truncate(MAX_ENTRADA);
        // Corta descartando o último pedaço, que pode ser meio segredo.
        while t.last().is_some_and(|c| !espaco(*c)) {
            t.pop();
        }
    }
    t.retain(|c| !invisivel(*c));
    for c in &mut t {
        if controle(*c) {
            *c = ' ';
        }
    }
    let t = trocar_urls(&t);
    let t = trocar_cabecalhos(&t);
    let t = trocar_esquemas_de_acesso(&t);
    let t = trocar_cifrados(&t);
    let t = trocar_segredos(&t);
    let t = trocar_emails(&t);
    let t = trocar_pastas(&t);
    let t = trocar_longos(&t);
    let junto = t.split(|c| espaco(*c)).filter(|p| !p.is_empty()).map(parte).collect::<Vec<_>>().join(" ");
    let total = junto.chars().count();
    if total <= limite {
        return junto;
    }
    // `slice(0, limit - 1)`: com limite zero o índice -1 tira só o último.
    let manter = if limite == 0 { total.saturating_sub(1) } else { limite - 1 };
    junto.chars().take(manter).chain(['…']).collect()
}

/// `sanitize(text)` com o limite padrão.
pub fn sanitize(texto: &str) -> String {
    sanitize_ate(texto, MAX_MENSAGEM)
}

/// Texto de um erro para o registro. `None` é `undefined`.
pub fn describe(erro: Option<&Js>) -> String {
    let Some(erro) = erro else { return "sem detalhes".into() };
    match erro {
        Js::Str(s) => s.clone(),
        Js::Null => "sem detalhes".into(),
        _ => {
            for chave in ["stack", "message"] {
                if let Some(Js::Str(s)) = erro.get(chave) {
                    if !js::trim(s).is_empty() {
                        return js::trim(s).to_string();
                    }
                }
            }
            erro.stringify()
        }
    }
}

/// Motivo e código de um processo que terminou.
pub fn gone(detalhes: Option<&Js>) -> String {
    let limpo = |chave: &str| {
        let valor = match detalhes.and_then(|d| d.get(chave)) {
            None | Some(Js::Null) => String::new(),
            Some(v) => js::texto(v),
        };
        let s: String = valor.chars().filter(|c| palavra(*c) || *c == '.' || *c == '-').take(40).collect();
        if s.is_empty() { "desconhecido".to_string() } else { s }
    };
    let tipo = match detalhes.and_then(|d| d.get("type")) {
        Some(v) if v.truthy() => format!("tipo: {}, ", limpo("type")),
        _ => String::new(),
    };
    format!("{tipo}motivo: {}, código: {}", limpo("reason"), limpo("exitCode"))
}

/// Horário do computador em ISO 8601 com o fuso. `deslocamento_min` = `-getTimezoneOffset()`.
pub fn local_stamp(ms: f64, deslocamento_min: i32) -> String {
    let Some(c) = tempo::civil(ms, deslocamento_min) else { return "data-inválida".into() };
    let abs = deslocamento_min.unsigned_abs();
    format!(
        "{}-{:02}-{:02}T{:02}:{:02}:{:02}.{:03}{}{:02}:{:02}",
        ano_local(c.ano),
        c.mes,
        c.dia,
        c.hora,
        c.minuto,
        c.segundo,
        c.ms,
        if deslocamento_min < 0 { '-' } else { '+' },
        abs / 60,
        abs % 60
    )
}

/// `String(getFullYear()).padStart(2, '0')`.
fn ano_local(ano: i64) -> String {
    let s = ano.to_string();
    if s.len() < 2 { format!("0{s}") } else { s }
}

/// `Number.isInteger(v) && v >= min`, senão o padrão.
fn inteiro(valor: Option<f64>, padrao: f64, min: f64) -> f64 {
    match valor {
        Some(v) if v.is_finite() && v.fract() == 0.0 && v >= min => v,
        _ => padrao,
    }
}

/// Conta as falhas repetidas do processo principal (`createBurstGuard`).
pub struct GuardaRajada {
    precisa: f64,
    janela: f64,
    falhas: Vec<f64>,
    avisado: f64,
}

impl GuardaRajada {
    pub fn new(limite: Option<f64>, janela_ms: Option<f64>) -> Self {
        GuardaRajada { precisa: inteiro(limite, 3.0, 1.0), janela: inteiro(janela_ms, 60_000.0, 1.0), falhas: Vec::new(), avisado: f64::NEG_INFINITY }
    }

    /// Uma falha no instante `agora`; `true` quando é hora de avisar.
    pub fn falha(&mut self, agora: f64) -> bool {
        let janela = self.janela;
        self.falhas.retain(|em| agora - em >= 0.0 && agora - em < janela);
        self.falhas.push(agora);
        let desde = agora - self.avisado;
        if (self.falhas.len() as f64) < self.precisa || (desde >= 0.0 && desde < janela) {
            return false;
        }
        self.avisado = agora;
        true
    }
}

/// Erro de disco: só o fato de ter falhado importa para o registro.
#[derive(Debug, Clone, Copy)]
pub struct Falha;

/// O disco que o registro usa. `ler` devolve texto UTF-8 (bytes inválidos viram U+FFFD,
/// como no `readFileSync(..., 'utf8')`).
pub trait DiscoRegistro {
    fn tamanho(&mut self, arquivo: &Path) -> Result<u64, Falha>;
    fn ler(&mut self, arquivo: &Path) -> Result<String, Falha>;
    fn acrescentar(&mut self, arquivo: &Path, texto: &str) -> Result<(), Falha>;
    fn criar_pasta(&mut self, pasta: &Path) -> Result<(), Falha>;
    fn renomear(&mut self, de: &Path, para: &Path) -> Result<(), Falha>;
    /// `rmSync(..., { force: true })`: arquivo ausente não é erro.
    fn remover(&mut self, arquivo: &Path) -> Result<(), Falha>;
    fn esvaziar(&mut self, arquivo: &Path) -> Result<(), Falha>;
}

/// Limites opcionais de `createAppLog` (`None` = padrão).
#[derive(Default, Clone, Copy)]
pub struct Opcoes {
    pub max_bytes: Option<f64>,
    pub max_arquivos: Option<f64>,
    pub max_memoria: Option<f64>,
}

pub struct Registro<D: DiscoRegistro> {
    pub disco: D,
    pasta: PathBuf,
    arquivo: PathBuf,
    copias: Vec<PathBuf>,
    limite: f64,
    manter: usize,
    linhas: Vec<String>,
}

impl<D: DiscoRegistro> Registro<D> {
    pub fn abrir(pasta: impl Into<PathBuf>, disco: D, opcoes: Opcoes) -> Self {
        let pasta = pasta.into();
        // O original não tem teto; aqui 1000 cópias evitam alocação absurda.
        let copias = inteiro(opcoes.max_arquivos, 5.0, 1.0).min(1000.0) as usize;
        let mut registro = Registro {
            disco,
            arquivo: pasta.join("app.log"),
            copias: (1..=copias).map(|i| pasta.join(format!("app.{i}.log"))).collect(),
            limite: inteiro(opcoes.max_bytes, 1_000_000.0, 1.0),
            manter: inteiro(opcoes.max_memoria, MAX_MEMORIA as f64, 1.0) as usize,
            linhas: Vec::new(),
            pasta,
        };
        let _ = registro.disco.criar_pasta(&registro.pasta);
        registro.carregar();
        registro
    }

    pub fn pasta(&self) -> &Path {
        &self.pasta
    }

    fn lembrar(&mut self, linha: &str) {
        self.linhas.push(if comprimento(linha) > MAX_GUARDADA { cortar(linha, MAX_GUARDADA) + "…" } else { linha.to_string() });
        if self.linhas.len() > self.manter {
            let sobra = self.linhas.len() - self.manter;
            self.linhas.drain(..sobra);
        }
    }

    /// app.log → app.1.log → …; o último apaga. Cada passo é isolado.
    fn girar(&mut self) {
        let n = self.copias.len();
        let _ = self.disco.remover(&self.copias[n - 1]);
        for i in (0..n - 1).rev() {
            let _ = self.disco.renomear(&self.copias[i], &self.copias[i + 1]);
        }
        let _ = self.disco.renomear(&self.arquivo, &self.copias[0]);
    }

    fn anexar(&mut self, texto: &str) {
        let tamanho = self.disco.tamanho(&self.arquivo).unwrap_or(0);
        if tamanho > 0 && tamanho as f64 + texto.len() as f64 > self.limite {
            self.girar();
        }
        if self.disco.acrescentar(&self.arquivo, texto).is_err() {
            let _ = self.disco.criar_pasta(&self.pasta);
            // Sem disco por ora: a linha fica na memória.
            let _ = self.disco.acrescentar(&self.arquivo, texto);
        }
    }

    /// Lê as últimas linhas de sessões anteriores, da mais nova para a mais antiga.
    fn carregar(&mut self) {
        let nomes: Vec<PathBuf> = std::iter::once(self.arquivo.clone()).chain(self.copias.iter().cloned()).collect();
        for nome in nomes {
            let Ok(texto) = self.disco.ler(&nome) else { continue };
            if !texto.is_empty() && !texto.ends_with('\n') {
                let _ = self.disco.acrescentar(&nome, "\n");
            }
            for cru in texto.split('\n').rev() {
                let linha = cru.strip_suffix('\r').unwrap_or(cru);
                if js::trim(linha).is_empty() {
                    continue;
                }
                self.linhas.insert(0, cortar(linha, MAX_GUARDADA));
                if self.linhas.len() >= self.manter {
                    return;
                }
            }
        }
    }

    /// `carimbo` é o resultado de `stamp(now())`; `None` se ele falhar.
    fn escrever(&mut self, nivel: &str, carimbo: Option<&str>, origem: &str, mensagem: &Js) {
        let mut fonte: String = origem.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-').take(MAX_ORIGEM).collect();
        if fonte.is_empty() {
            fonte = "app".into();
        }
        let texto = match mensagem {
            Js::Str(s) => sanitize(s),
            outro => sanitize(&describe(Some(outro))),
        };
        let linha = format!("{} [{nivel}] [{fonte}] {texto}", carimbo.unwrap_or("sem-data"));
        self.lembrar(&linha);
        self.anexar(&(linha + "\n"));
    }

    pub fn info(&mut self, carimbo: Option<&str>, origem: &str, mensagem: &Js) {
        self.escrever("info", carimbo, origem, mensagem);
    }

    pub fn warn(&mut self, carimbo: Option<&str>, origem: &str, mensagem: &Js) {
        self.escrever("aviso", carimbo, origem, mensagem);
    }

    pub fn error(&mut self, carimbo: Option<&str>, origem: &str, mensagem: &Js) {
        self.escrever("erro", carimbo, origem, mensagem);
    }

    /// Últimas linhas, mais antiga primeiro. `None` = argumento omitido.
    pub fn read(&self, quantas: Option<f64>) -> &[String] {
        let pedido = match quantas {
            None => self.manter as f64,
            Some(n) => inteiro(Some(n), 0.0, 1.0),
        };
        let total = pedido.min(self.linhas.len() as f64) as usize;
        &self.linhas[self.linhas.len() - total..]
    }

    /// Apaga o registro; `false` se algum arquivo não pôde ser limpo (a memória também fica).
    pub fn clear(&mut self) -> bool {
        let mut ok = true;
        let nomes: Vec<PathBuf> = std::iter::once(self.arquivo.clone()).chain(self.copias.iter().cloned()).collect();
        for nome in nomes {
            if self.disco.remover(&nome).is_err() && self.disco.esvaziar(&nome).is_err() {
                ok = false;
            }
        }
        if ok {
            self.linhas.clear();
        }
        ok
    }
}
