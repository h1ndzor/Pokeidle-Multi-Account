//! Porta de `src/backup-session.js`: a ponte entre a tela e o `preferences.json`.
use crate::backup::{export_of, merge_into, parse_backup, rotulo, MAX_BYTES};
use crate::gravacao::{write_restricted, DiscoGravacao, ErroDisco};
use registro::js::{cortar, Js};
use registro::tempo;

pub const TTL_MS: f64 = 2.0 * 60.0 * 1000.0;
const GRANDE: &str = "O arquivo é grande demais para ser um backup (o máximo é 256 KB).";
const ILEGIVEL: &str = "O arquivo do backup não pôde ser lido.";
const SEM_PREVIA: &str = "Faça a prévia do backup de novo antes de aplicar: ela vale por 2 minutos e serve uma vez só.";

/// Disco da sessão de backup.
pub trait DiscoBackup: DiscoGravacao {
    fn existe(&mut self, caminho: &str) -> bool;
    /// Lê no máximo `limite` + 1 bytes, de uma abertura só: um byte a mais já diz que o arquivo passa do limite, mesmo que
    /// ele cresça ou seja trocado durante a leitura.
    fn ler_ate(&mut self, caminho: &str, limite: u64) -> Result<Vec<u8>, ErroDisco>;
    fn ler(&mut self, caminho: &str) -> Result<Vec<u8>, ErroDisco>;
}

/// Relógio, sorteio e registro.
pub trait Ambiente {
    fn agora(&mut self) -> f64;
    /// Nome de temporário novo ao lado de `destino` (ver `temporary_path`).
    fn temporario(&mut self, destino: &str) -> String;
    fn info(&mut self, mensagem: &str);
    fn error(&mut self, mensagem: &str);
}

/// Resposta de `previewFrom`.
#[derive(Debug, Default)]
pub struct Previa {
    pub ok: bool,
    /// Quantas preferências do arquivo aplicar vai trazer.
    pub quantas: usize,
    pub descartadas: usize,
    pub erro: String,
    /// Os nomes, para a pessoa, do que será trazido.
    pub trazidas: Vec<&'static str>,
    /// Os nomes do que o arquivo traz, mas fica como está neste computador.
    pub mantidas: Vec<&'static str>,
}

struct Pendente {
    expira: f64,
    preferencias: Js,
}

struct Aplicado {
    preferencias: Js,
    /// `JSON.stringify` de cada chave na memória ao aplicar (`None` = ausente).
    antes: Vec<(String, Option<String>)>,
    antes_kick: Vec<(String, Option<String>)>,
}

fn separador(c: char) -> bool {
    c == '/' || (cfg!(windows) && c == '\\')
}

/// `path.basename`.
fn nome_base(caminho: &str) -> &str {
    let sem_barra = caminho.trim_end_matches(separador);
    sem_barra.rsplit(separador).next().unwrap_or("")
}

/// `<mesma pasta>/<nome sem extensão>.antes-do-backup.json`.
fn caminho_antes(arquivo: &str) -> String {
    let nome = nome_base(arquivo);
    let pasta = &arquivo[..arquivo.len() - nome.len()];
    let tronco = match nome.rfind('.') {
        Some(i) if i > 0 => &nome[..i],
        _ => nome,
    };
    format!("{pasta}{tronco}.antes-do-backup.json")
}

fn codigo(erro: &ErroDisco) -> String {
    match &erro.codigo {
        Some(c) if (1..=40).contains(&c.len()) && c.bytes().all(|b| b.is_ascii_uppercase() || b.is_ascii_digit() || b == b'_') => {
            format!(" (código {c})")
        }
        _ => String::new(),
    }
}

fn varias(quantas: usize, palavra: &str) -> String {
    format!("{quantas} {palavra}{}", if quantas == 1 { "" } else { "s" })
}

fn serial(valor: Option<&Js>) -> Option<String> {
    valor.map(Js::stringify)
}

/// `backupFileName`. `deslocamento_min` = `-getTimezoneOffset()`.
pub fn backup_file_name(agora: f64, deslocamento_min: i32) -> String {
    match tempo::civil(agora, deslocamento_min) {
        None => "pokeidle-multi-backup.json".into(),
        Some(c) => format!("pokeidle-multi-backup-{}-{:02}-{:02}.json", c.ano, c.mes, c.dia),
    }
}

pub struct Sessao<D: DiscoBackup, A: Ambiente> {
    pub disco: D,
    pub ambiente: A,
    pub file: String,
    pub before: String,
    versao: String,
    ttl: f64,
    /// As únicas chaves que aplicar pode mudar.
    restauraveis: &'static [&'static str],
    pendente: Option<Pendente>,
    aplicado: Option<Aplicado>,
}

/// Falha ao ler as preferências atuais: a mensagem já está pronta para a tela.
enum Falha {
    Limpa(String),
    Disco(ErroDisco),
}

impl<D: DiscoBackup, A: Ambiente> Sessao<D, A> {
    /// `restauraveis`: as únicas chaves que aplicar pode mudar. É obrigatório dizer, e o filtro é feito na prévia: o que
    /// está fora da lista nem chega a ficar guardado para aplicar.
    pub fn new(arquivo: &str, disco: D, ambiente: A, versao: &str, ttl: f64, restauraveis: &'static [&'static str]) -> Self {
        Sessao {
            disco,
            ambiente,
            file: arquivo.to_string(),
            before: caminho_antes(arquivo),
            versao: versao.to_string(),
            ttl,
            restauraveis,
            pendente: None,
            aplicado: None,
        }
    }

    /// Preferências atuais como estão no disco; sem arquivo, vazias. Bytes que não são UTF-8 e
    /// JSON que o Rust não lê igual ao Node contam como ilegíveis.
    fn atual(&mut self) -> Result<Js, String> {
        if !self.disco.existe(&self.file) {
            return Ok(Js::Obj(Vec::new()));
        }
        let lido = self.disco.ler(&self.file);
        let extra = match &lido {
            Err(erro) => codigo(erro),
            Ok(_) => String::new(),
        };
        lido.ok()
            .and_then(|b| String::from_utf8(b).ok())
            .and_then(|t| Js::parse(&t).ok())
            // Muito funda não entra no ciclo de restauração: clone, comparação e
            // gravação indentada são recursivos (ver LIMITE_NIVEIS no lib.rs).
            .filter(|salvo| salvo.profundidade() <= crate::LIMITE_NIVEIS)
            .ok_or_else(|| format!("As preferências atuais do app não puderam ser lidas do disco{extra}. Nada foi alterado."))
    }

    fn recusar(&mut self, o_que: &str, mensagem: String) -> String {
        self.ambiente.error(&format!("Falha ao {o_que}: {mensagem}"));
        mensagem
    }

    fn substituir(&mut self, destino: &str, dados: &[u8]) -> Result<(), ErroDisco> {
        let temporario = self.ambiente.temporario(destino);
        write_restricted(&mut self.disco, destino, &temporario, dados)
    }

    /// Devolve quantos valores foram descartados.
    pub fn export_to(&mut self, destino: &str) -> Result<usize, String> {
        let rotulo = cortar(nome_base(destino), 120);
        // No Windows, maiúsculas e minúsculas dão no mesmo arquivo.
        let minusculo = destino.to_lowercase();
        if [&self.file, &self.before].iter().any(|proprio| proprio.to_lowercase() == minusculo) {
            self.ambiente.info(&format!("Exportação recusada: {rotulo} é arquivo do próprio app"));
            return Err("Escolha outro nome: este arquivo é o das preferências do app.".into());
        }
        let o_que = format!("exportar o backup ({rotulo})");
        let saida = match self.atual() {
            Ok(salvo) => {
                let agora = self.ambiente.agora();
                export_of(Some(&salvo), Some(&Js::Str(self.versao.clone())), agora)
            }
            Err(mensagem) => return Err(self.recusar(&o_que, mensagem)),
        };
        if let Err(erro) = self.substituir(destino, saida.arquivo.stringify_indentado().as_bytes()) {
            let mensagem = format!("Não foi possível gravar o arquivo do backup{}. Escolha outra pasta.", codigo(&erro));
            return Err(self.recusar(&o_que, mensagem));
        }
        let quantas = saida.arquivo.get("preferencias").map_or(0, |p| p.entradas().len());
        let extra = if saida.descartadas > 0 {
            format!(" Descartados por parecerem senha ou token: {}.", saida.descartadas)
        } else {
            String::new()
        };
        self.ambiente.info(&format!("Backup exportado para {rotulo}: {}.{extra}", varias(quantas, "preferência")));
        Ok(saida.descartadas)
    }

    pub fn preview_from(&mut self, origem: &str) -> Previa {
        let nome = cortar(nome_base(origem), 120);
        let lido = match self.disco.ler_ate(origem, MAX_BYTES) {
            Err(_) => Err(ILEGIVEL.to_string()),
            Ok(bytes) if bytes.len() as u64 > MAX_BYTES => Err(GRANDE.to_string()),
            Ok(bytes) => match String::from_utf8(bytes).ok() {
                None => Err(ILEGIVEL.to_string()),
                Some(texto) => {
                    let lido = parse_backup(Some(&texto), true);
                    if lido.ok { Ok(lido) } else { Err(lido.erro) }
                }
            },
        };
        // A prévia nova toma o lugar da anterior; uma recusada não deixa nenhuma.
        self.pendente = None;
        match lido {
            Err(erro) => {
                self.ambiente.error(&format!("Backup recusado ({nome}): {erro}"));
                Previa { erro, ..Previa::default() }
            }
            Ok(lido) => {
                let expira = self.ambiente.agora() + self.ttl;
                let mut preferencias = Js::Obj(Vec::new());
                let (mut trazidas, mut mantidas) = (Vec::new(), Vec::new());
                for (chave, valor) in lido.preferencias.entradas() {
                    if self.restauraveis.contains(&chave.as_str()) {
                        preferencias.set(chave, valor.clone());
                        trazidas.push(rotulo(chave));
                    } else {
                        mantidas.push(rotulo(chave));
                    }
                }
                let quantas = trazidas.len();
                let mut extra = if lido.descartadas > 0 { format!(" Descartados: {}.", lido.descartadas) } else { String::new() };
                if !mantidas.is_empty() {
                    extra += &format!(" Ficam como estão: {}.", mantidas.len());
                }
                if quantas == 0 {
                    // Nada restaurável: a pendência vazia NÃO fica (revisão de 27/12; divergência deliberada do
                    // app atual, anotada no README e no `gerar-sessao.cjs`). Um `apply` direto depois desta prévia
                    // recusa sem gravar nada — nem a cópia de segurança, nem as preferências.
                    self.ambiente.info(&format!("Prévia do backup {nome}: {}.{extra}", varias(quantas, "preferência")));
                    return Previa { ok: true, quantas: 0, descartadas: lido.descartadas, erro: String::new(), trazidas, mantidas };
                }
                self.pendente = Some(Pendente { expira, preferencias });
                self.ambiente.info(&format!("Prévia do backup {nome}: {}.{extra}", varias(quantas, "preferência")));
                Previa { ok: true, quantas, descartadas: lido.descartadas, erro: String::new(), trazidas, mantidas }
            }
        }
    }

    /// Guarda a cópia de segurança e grava o backup por cima das preferências.
    fn gravar(&mut self, preferencias: &Js, etapa: &mut &str) -> Result<Js, Falha> {
        let salvo = self.atual().map_err(Falha::Limpa)?;
        *etapa = "guardar a cópia de segurança";
        if self.disco.existe(&self.file) {
            // A origem privada também fica de fora da cópia local pré-restauração.
            let dados = if salvo.get("mobileAccess").is_some() {
                let mut local = salvo.clone();
                local.remove("mobileAccess");
                local.stringify_indentado().into_bytes()
            } else {
                self.disco.ler(&self.file).map_err(Falha::Disco)?
            };
            let antes = self.before.clone();
            self.substituir(&antes, &dados).map_err(Falha::Disco)?;
        }
        *etapa = "gravar as preferências";
        let gravado = merge_into(Some(&salvo), Some(preferencias));
        let arquivo = self.file.clone();
        self.substituir(&arquivo, gravado.stringify_indentado().as_bytes()).map_err(Falha::Disco)?;
        Ok(gravado)
    }

    /// Há uma prévia aceita e ainda dentro do prazo? A vencida sai da memória.
    pub fn previa_valida(&mut self) -> bool {
        let valida = match &self.pendente {
            Some(p) => self.ambiente.agora() < p.expira,
            None => false,
        };
        if !valida {
            self.pendente = None;
        }
        valida
    }

    /// `apply(memory)`: `Ok` significa gravado, vale quando o app reiniciar.
    pub fn apply(&mut self, memoria: Option<&Js>) -> Result<(), String> {
        self.previa_valida();
        let Some(previa) = self.pendente.as_ref().map(|p| p.preferencias.clone()) else {
            self.ambiente.error("Backup não aplicado: não há prévia válida (não feita, vencida ou já usada).");
            return Err(SEM_PREVIA.into());
        };
        let mut etapa = "ler as preferências atuais";
        let gravado = match self.gravar(&previa, &mut etapa) {
            Ok(g) => g,
            Err(falha) => {
                let mensagem = match falha {
                    Falha::Limpa(m) => m,
                    Falha::Disco(e) => format!("O backup não pôde ser aplicado{}. As preferências ficaram como estavam.", codigo(&e)),
                };
                return Err(self.recusar(&format!("aplicar o backup, ao {etapa}"), mensagem));
            }
        };
        self.pendente = None; // Uso único.
        let mut preferencias = merge_into(self.aplicado.as_ref().map(|a| &a.preferencias), Some(&previa));
        // O estado do pin é o que a escrita de fato resolveu.
        match gravado.get("names") {
            Some(nomes) => preferencias.set("names", nomes.clone()),
            None => preferencias.remove("names"),
        }
        let antes = preferencias
            .entradas()
            .iter()
            .filter(|(k, _)| k != "kick")
            .map(|(k, _)| (k.clone(), serial(memoria.and_then(|m| m.get(k)))))
            .collect();
        let memoria_kick = memoria.and_then(|m| m.get("kick"));
        let antes_kick = preferencias
            .get("kick")
            .map_or(&[][..], Js::entradas)
            .iter()
            .map(|(k, _)| (k.clone(), serial(memoria_kick.and_then(|m| m.get(k)))))
            .collect();
        self.aplicado = Some(Aplicado { preferencias, antes, antes_kick });
        let mensagem = format!(
            "Backup aplicado: {} por cima das atuais; cópia de segurança em {}. Vale quando o app reiniciar.",
            varias(previa.entradas().len(), "preferência"),
            nome_base(&self.before)
        );
        self.ambiente.info(&mensagem);
        Ok(())
    }

    /// O que gravar depois de um backup aplicado. `memoria` que não é objeto volta como veio.
    pub fn pin(&self, memoria: &Js) -> Js {
        let Some(aplicado) = &self.aplicado else { return memoria.clone() };
        if !memoria.is_obj() {
            return memoria.clone();
        }
        let buscar = |lista: &[(String, Option<String>)], chave: &str| lista.iter().find(|(k, _)| k == chave).and_then(|(_, v)| v.clone());
        let mut saida = memoria.clone();
        for (chave, valor) in aplicado.preferencias.entradas() {
            if chave == "kick" {
                let na_memoria = memoria.get("kick");
                let mut kick = Js::espalhar(na_memoria);
                for (campo, novo) in valor.entradas() {
                    if serial(na_memoria.and_then(|m| m.get(campo))) == buscar(&aplicado.antes_kick, campo) {
                        kick.set(campo, novo.clone());
                    }
                }
                saida.set("kick", kick);
            } else if serial(memoria.get(chave)) == buscar(&aplicado.antes, chave) {
                saida.set(chave, valor.clone());
            }
        }
        saida
    }

    pub fn applied(&self) -> Option<&Js> {
        self.aplicado.as_ref().map(|a| &a.preferencias)
    }
}
