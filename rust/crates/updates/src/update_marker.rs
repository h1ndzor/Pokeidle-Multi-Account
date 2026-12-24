//! Porta de `src/update-marker.js`: a marca da versão esperada de uma atualização.
//! O disco e o relógio entram por parâmetro (`Fs` e `agora`), como o `fs` e o `now`
//! do original. Nunca lança: falha de disco na gravação devolve `false`, e arquivo
//! ausente, quebrado ou ilegível vale "sem marca". A conferência é uma vez por abertura.
use crate::js::Js;

/// O pedaço de `fs` que o original usa. O modo `0o600` da gravação é do disco real:
/// quem implementa `Fs` aplica a permissão (a porta não o representa).
pub trait Fs {
    /// `fs.writeFileSync(arquivo, dados, { mode: 0o600 })`.
    fn escrever(&mut self, arquivo: &str, dados: &str) -> Result<(), ()>;
    /// `fs.readFileSync(arquivo, 'utf8')`.
    fn ler(&mut self, arquivo: &str) -> Result<String, ()>;
    /// `fs.rmSync(arquivo, { force: true })`.
    fn remover(&mut self, arquivo: &str) -> Result<(), ()>;
}

/// createUpdateMarker({ file, fs, now }): agora devolve o valor de Date.now(); nulo
/// representa o now ausente do JS (a chave "at" sai do JSON).
pub struct Marcador<F: Fs, R: FnMut() -> Js> {
    arquivo: String,
    fs: F,
    agora: R,
    consumida: bool,
}

impl<F: Fs, R: FnMut() -> Js> Marcador<F, R> {
    pub fn novo(arquivo: &str, fs: F, agora: R) -> Self {
        Marcador { arquivo: arquivo.to_string(), fs, agora, consumida: false }
    }

    /// `mark`: guarda a versão que deve estar no próximo início.
    /// Versão não textual (ou vazia) não grava e devolve `false`, como o `typeof` do original.
    /// A E/S por trás do marcador, para quem inspeciona (o teste compara disco e chamadas).
    pub fn fs(&self) -> &F {
        &self.fs
    }

    pub fn marcar(&mut self, versao: &Js) -> bool {
        let Js::Str(v) = versao else { return false };
        if v.is_empty() {
            return false;
        }
        let agora = (self.agora)();
        let mut campos: Vec<(String, Js)> = vec![("version".into(), versao.clone())];
        if agora != Js::Null {
            campos.push(("at".into(), agora));
        }
        let conteudo = Js::Obj(campos).stringify();
        self.fs.escrever(&self.arquivo, &conteudo).is_ok()
    }

    /// `consume`: lê e apaga a marca; depois da primeira leitura, mais nada.
    /// Falha de leitura ou conteúdo sem versão textual vale `None`; a remoção que falha
    /// fica para a próxima abertura tentar de novo, como no original.
    pub fn consumir(&mut self) -> Option<String> {
        if self.consumida {
            return None;
        }
        self.consumida = true;
        let Ok(bruto) = self.fs.ler(&self.arquivo) else { return None };
        let _ = self.fs.remover(&self.arquivo);
        let Ok(dados) = Js::parse(&bruto) else { return None };
        match dados.get("version") {
            Some(Js::Str(v)) if !v.is_empty() => Some(v.clone()),
            _ => None,
        }
    }
}
