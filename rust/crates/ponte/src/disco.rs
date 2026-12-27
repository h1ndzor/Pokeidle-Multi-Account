//! Disco de verdade para os crates `preferencias` e `registro`.
use preferencias::backup_session::DiscoBackup;
use preferencias::gravacao::{DiscoGravacao, ErroDisco};
use registro::app_log::{DiscoRegistro, Falha};
use std::fs::{self, File, OpenOptions};
use std::io::{self, ErrorKind, Read, Write};
use std::path::Path;

/// Código no formato do Node, que é o que as regras e o registro esperam.
pub fn codigo(e: &io::Error) -> String {
    match e.kind() {
        ErrorKind::NotFound => "ENOENT".into(),
        ErrorKind::PermissionDenied => "EACCES".into(),
        ErrorKind::AlreadyExists => "EEXIST".into(),
        ErrorKind::IsADirectory => "EISDIR".into(),
        ErrorKind::StorageFull => "ENOSPC".into(),
        _ => e.raw_os_error().map_or_else(|| "EIO".into(), |n| format!("erro {n} do sistema")),
    }
}

fn erro(e: io::Error) -> ErroDisco {
    ErroDisco::novo(&codigo(&e))
}

fn existe_ou_nao(r: io::Result<()>) -> io::Result<()> {
    match r {
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(()),
        r => r,
    }
}

/// Cria o arquivo de novo, só para o dono, e espera os dados chegarem ao disco. O que havia com esse nome é apagado antes.
pub fn novo_restrito(caminho: &str, dados: &[u8]) -> io::Result<()> {
    existe_ou_nao(fs::remove_file(caminho))?;
    let mut f = criar_restrito(caminho)?;
    f.write_all(dados)?;
    f.sync_all()
}

/// Só cria arquivo novo. No Unix nasce 0600; no Windows vale a permissão da pasta do usuário.
fn criar_restrito(caminho: &str) -> io::Result<File> {
    let mut o = OpenOptions::new();
    o.write(true).create_new(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut o, 0o600);
    o.open(caminho)
}

#[derive(Debug, Clone, Copy, Default)]
pub struct Disco;

impl DiscoGravacao for Disco {
    type Arquivo = File;

    fn criar_exclusivo(&mut self, caminho: &str) -> Result<File, ErroDisco> {
        criar_restrito(caminho).map_err(erro)
    }
    fn escrever(&mut self, arquivo: &mut File, dados: &[u8]) -> Result<(), ErroDisco> {
        arquivo.write_all(dados).map_err(erro)
    }
    /// Espera os dados chegarem ao disco antes da troca: uma queda de energia não pode deixar o arquivo vazio.
    fn fechar(&mut self, arquivo: File) -> Result<(), ErroDisco> {
        arquivo.sync_all().map_err(erro)
    }
    fn renomear(&mut self, de: &str, para: &str) -> Result<(), ErroDisco> {
        fs::rename(de, para).map_err(erro)
    }
    fn remover(&mut self, caminho: &str) -> Result<(), ErroDisco> {
        existe_ou_nao(fs::remove_file(caminho)).map_err(erro)
    }
}

impl DiscoBackup for Disco {
    fn existe(&mut self, caminho: &str) -> bool {
        Path::new(caminho).exists()
    }
    fn ler_ate(&mut self, caminho: &str, limite: u64) -> Result<Vec<u8>, ErroDisco> {
        let mut dados = Vec::new();
        File::open(caminho).and_then(|f| f.take(limite + 1).read_to_end(&mut dados)).map_err(erro)?;
        Ok(dados)
    }
    fn ler(&mut self, caminho: &str) -> Result<Vec<u8>, ErroDisco> {
        fs::read(caminho).map_err(erro)
    }
}

impl DiscoRegistro for Disco {
    fn tamanho(&mut self, arquivo: &Path) -> Result<u64, Falha> {
        fs::metadata(arquivo).map(|m| m.len()).map_err(|_| Falha)
    }
    fn ler(&mut self, arquivo: &Path) -> Result<String, Falha> {
        fs::read(arquivo).map(|b| String::from_utf8_lossy(&b).into_owned()).map_err(|_| Falha)
    }
    fn acrescentar(&mut self, arquivo: &Path, texto: &str) -> Result<(), Falha> {
        OpenOptions::new().append(true).create(true).open(arquivo).and_then(|mut f| f.write_all(texto.as_bytes())).map_err(|_| Falha)
    }
    fn criar_pasta(&mut self, pasta: &Path) -> Result<(), Falha> {
        fs::create_dir_all(pasta).map_err(|_| Falha)
    }
    fn renomear(&mut self, de: &Path, para: &Path) -> Result<(), Falha> {
        fs::rename(de, para).map_err(|_| Falha)
    }
    fn remover(&mut self, arquivo: &Path) -> Result<(), Falha> {
        existe_ou_nao(fs::remove_file(arquivo)).map_err(|_| Falha)
    }
    fn esvaziar(&mut self, arquivo: &Path) -> Result<(), Falha> {
        fs::write(arquivo, "").map_err(|_| Falha)
    }
}
