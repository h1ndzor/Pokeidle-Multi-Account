//! Porta de `src/restricted-write.js`: temporário novo e exclusivo (0600) e troca por rename.

/// Erro de disco; `codigo` é o `error.code` do Node (`EACCES`, `ENOSPC`…), quando há.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ErroDisco {
    pub codigo: Option<String>,
}

impl ErroDisco {
    pub fn novo(codigo: &str) -> ErroDisco {
        ErroDisco { codigo: Some(codigo.to_string()) }
    }
}

/// Operações da gravação atômica. Quem implementa **deve** criar o arquivo com exclusão
/// (`create_new`) e restrição 0600 já na criação.
pub trait DiscoGravacao {
    type Arquivo;
    fn criar_exclusivo(&mut self, caminho: &str) -> Result<Self::Arquivo, ErroDisco>;
    fn escrever(&mut self, arquivo: &mut Self::Arquivo, dados: &[u8]) -> Result<(), ErroDisco>;
    fn fechar(&mut self, arquivo: Self::Arquivo) -> Result<(), ErroDisco>;
    fn renomear(&mut self, de: &str, para: &str) -> Result<(), ErroDisco>;
    /// `rmSync(..., { force: true })`.
    fn remover(&mut self, caminho: &str) -> Result<(), ErroDisco>;
}

/// `temporaryPath`: `sorteio` são 6 bytes aleatórios em hexadecimal.
pub fn temporary_path(destino: &str, processo: u32, sorteio: &str) -> String {
    format!("{destino}.{processo}.{sorteio}.tmp")
}

/// `writeRestricted`. `temporario` deve ser um nome novo ao lado de `destino`.
pub fn write_restricted<D: DiscoGravacao>(disco: &mut D, destino: &str, temporario: &str, dados: &[u8]) -> Result<(), ErroDisco> {
    // Só o arquivo que ESTE escritor abriu pode ser apagado.
    let mut arquivo = disco.criar_exclusivo(temporario)?;
    let escrito = disco.escrever(&mut arquivo, dados);
    let resultado = disco.fechar(arquivo).and(escrito).and_then(|()| disco.renomear(temporario, destino));
    if resultado.is_err() {
        // O temporário fica; a próxima gravação usa outro nome.
        let _ = disco.remover(temporario);
    }
    resultado
}
