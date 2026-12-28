//! Abrir, gravar e recriar o `preferences.json` desta versão. A decisão de quando gravar é de `preferencias::guarda`
//! e a troca do arquivo de uma vez é de `preferencias::gravacao`; aqui fica a ordem dos passos de `src/main.js`.
use crate::config;
use crate::disco::{codigo, Disco};
use crate::js::para_valor;
use preferencias::gravacao::{temporary_path, write_restricted, DiscoGravacao};
use preferencias::guarda::{start_read, Guarda};
use serde_json::Value;
use std::path::{Path, PathBuf};

pub const ARQUIVO: &str = "preferences.json";

pub struct Preferencias {
    pasta: PathBuf,
    guarda: Guarda,
    disco: Disco,
}

/// O que a abertura encontrou.
pub struct Aberta {
    pub preferencias: Preferencias,
    pub config: Value,
    /// Texto para o registro quando a leitura falhou e as gravações ficaram suspensas.
    pub aviso: Option<String>,
}

fn texto_do(caminho: &Path) -> String {
    caminho.to_string_lossy().into_owned()
}

impl Preferencias {
    /// Só a ausência confirmada do arquivo é primeira execução. Arquivo que não lê ou não é JSON suspende as gravações
    /// e é preservado numa cópia ao lado; o app abre com os valores padrão.
    pub fn abrir(pasta: &Path, carimbo: &str, agora: f64) -> Aberta {
        let mut p = Preferencias { pasta: pasta.to_path_buf(), guarda: Guarda::new(carimbo), disco: Disco };
        let lido = std::fs::read(p.caminho());
        let motivo = lido.as_ref().err().map(codigo);
        let abertura = start_read(lido.as_deref().map_err(|_| motivo.as_deref()));
        let mut config = match &abertura.saved {
            Some(salvo) => config::montar(&para_valor(salvo), agora),
            None => config::padrao(abertura.exists),
        };
        config::desligar_recarga_por_memoria(&mut config);
        config::desligar_recuperacao_automatica(&mut config);
        let aviso = (abertura.decisao.outcome == "suspended").then(|| {
            p.guarda.suspend(abertura.decisao.reason);
            let mut texto = match &motivo {
                Some(m) => format!("O preferences.json não pôde ser lido ({m})."),
                None => "O preferences.json não é um JSON válido.".into(),
            };
            if let (true, Ok(cru)) = (abertura.decisao.preserve, &lido) {
                texto += &match p.copiar(cru) {
                    Ok(copia) => format!(" O original foi preservado em {}.", copia.file_name().unwrap_or_default().to_string_lossy()),
                    Err(e) => format!(" A cópia de preservação falhou ({e})."),
                };
            }
            texto + " Gravações automáticas suspensas."
        });
        Aberta { preferencias: p, config, aviso }
    }

    pub fn caminho(&self) -> PathBuf {
        self.pasta.join(ARQUIVO)
    }

    /// Pasta de dados desta versão (onde ficam também os arquivos auxiliares do app).
    pub fn pasta(&self) -> &Path {
        &self.pasta
    }

    pub fn suspensas(&self) -> bool {
        self.guarda.suspended()
    }

    /// Quem muda algo fora do arquivo (como o registro do Windows) confere aqui ANTES de mudar.
    pub fn pode_salvar(&self) -> Result<(), String> {
        if self.guarda.can_save() {
            Ok(())
        } else {
            Err("As preferências não puderam ser lidas na abertura; as gravações automáticas estão suspensas e nada foi gravado.".into())
        }
    }

    pub fn salvar(&mut self, config: &Value, sorteio: &str) -> Result<(), String> {
        self.salvar_texto(&config::texto(config), sorteio)
    }

    /// Grava o texto já montado (o `preferenceText` com o `pin` do backup): quem chama decide o conteúdo.
    pub fn salvar_texto(&mut self, texto: &str, sorteio: &str) -> Result<(), String> {
        self.pode_salvar()?;
        self.gravar(texto, sorteio).map_err(|e| format!("Não foi possível salvar as preferências ({e})."))
    }

    fn gravar(&mut self, texto: &str, sorteio: &str) -> Result<(), String> {
        std::fs::create_dir_all(&self.pasta).map_err(|e| codigo(&e))?;
        let destino = texto_do(&self.caminho());
        let temporario = temporary_path(&destino, std::process::id(), sorteio);
        write_restricted(&mut self.disco, &destino, &temporario, texto.as_bytes()).map_err(|e| e.codigo.unwrap_or_default())
    }

    /// Cópia nova e exclusiva dos bytes. Só apaga o que esta tentativa criou.
    fn copiar(&mut self, cru: &[u8]) -> Result<PathBuf, String> {
        let pasta = self.pasta.clone();
        let nome = self.guarda.copy_name(|n| pasta.join(n).exists()).ok_or("nenhum nome de cópia livre")?;
        let destino = pasta.join(nome);
        let caminho = texto_do(&destino);
        let codigo_de = |e: preferencias::gravacao::ErroDisco| e.codigo.unwrap_or_default();
        let mut arquivo = self.disco.criar_exclusivo(&caminho).map_err(codigo_de)?;
        let escrito = self.disco.escrever(&mut arquivo, cru);
        match self.disco.fechar(arquivo).and(escrito) {
            Ok(()) => Ok(destino),
            Err(e) => {
                let _ = self.disco.remover(&caminho);
                Err(codigo_de(e))
            }
        }
    }

    /// "Começar com os padrões", depois de a pessoa confirmar. O original só sai do lugar quando já existe uma cópia
    /// conferida e o arquivo novo está inteiro. Falhando qualquer passo, nada muda e as gravações seguem suspensas.
    pub fn recriar(&mut self, sorteio: &str) -> Result<Value, String> {
        let caminho = self.caminho();
        let regular = std::fs::symlink_metadata(&caminho).map_err(|e| codigo(&e))?.is_file();
        if !regular {
            return Err("o objeto no lugar das preferências não é um arquivo comum".into());
        }
        let cru = std::fs::read(&caminho).map_err(|e| codigo(&e))?;
        let copia = self.copiar(&cru)?;
        let mut novo = config::padrao(false);
        config::desligar_recarga_por_memoria(&mut novo);
        config::desligar_recuperacao_automatica(&mut novo);
        let r = match std::fs::read(&copia) {
            Ok(c) if c == cru => self.gravar(&config::texto(&novo), sorteio),
            _ => Err("a cópia não confere com o original".into()),
        };
        if let Err(e) = r {
            let _ = self.disco.remover(&texto_do(&copia));
            return Err(e);
        }
        self.guarda.resume();
        Ok(novo)
    }
}
