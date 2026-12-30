//! Copiar um texto para a área de transferência. Aqui fica só a ordem dos passos; quem fala com o Windows é
//! `rust/app/src/sistema.rs`.

/// A área de transferência. Soltar um `Bloco` libera a memória dele.
pub trait Area {
    type Bloco;
    /// Memória com o texto, pronta para entregar. Não mexe na área.
    fn preparar(&mut self, texto: &str) -> Result<Self::Bloco, String>;
    fn abrir(&mut self) -> Result<(), String>;
    fn esvaziar(&mut self) -> Result<(), String>;
    /// O Windows só passa a ser dono do bloco se aceitar; recusado, ele é solto aqui.
    fn entregar(&mut self, bloco: Self::Bloco) -> Result<(), String>;
    fn fechar(&mut self);
}

/// Tudo que pode falhar vem antes de esvaziar. Se mesmo assim o Windows recusar o texto novo, o comando falha e a área
/// pode ficar vazia: o texto anterior NÃO é guardado nem devolvido. Um backup devolvido voltaria sem as restrições de
/// histórico e nuvem que a área original tinha, e ler texto de outro programa sem limite de tamanho não é seguro.
///
pub fn copiar<A: Area>(area: &mut A, texto: &str) -> Result<(), String> {
    let novo = area.preparar(texto)?;
    area.abrir()?;
    // Da abertura em diante, a área fecha mesmo com erro: presa, ela bloquearia o resto do sistema.
    let r = area.esvaziar().and_then(|_| area.entregar(novo));
    area.fechar();
    r
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{cell::Cell, rc::Rc};

    struct Bloco(String, Rc<Cell<i32>>);
    impl Drop for Bloco {
        fn drop(&mut self) {
            self.1.set(self.1.get() - 1);
        }
    }

    /// Falha na chamada `falha`. `vivos`: blocos que são do programa neste momento.
    #[derive(Default)]
    struct Falsa {
        falha: &'static str,
        conteudo: Option<String>,
        aberta: bool,
        vivos: Rc<Cell<i32>>,
        fechadas: u32,
    }
    impl Falsa {
        fn passo(&self, nome: &str) -> Result<(), String> {
            if self.falha == nome { Err(nome.into()) } else { Ok(()) }
        }
        fn bloco(&self, texto: &str) -> Bloco {
            self.vivos.set(self.vivos.get() + 1);
            Bloco(texto.into(), self.vivos.clone())
        }
    }
    impl Area for Falsa {
        type Bloco = Bloco;
        fn preparar(&mut self, texto: &str) -> Result<Bloco, String> {
            assert!(!self.aberta, "a memória vem antes de prender a área");
            self.passo("preparar").map(|_| self.bloco(texto))
        }
        fn abrir(&mut self) -> Result<(), String> {
            self.passo("abrir")?;
            self.aberta = true;
            Ok(())
        }
        fn esvaziar(&mut self) -> Result<(), String> {
            assert!(self.aberta);
            self.passo("esvaziar")?;
            self.conteudo = None;
            Ok(())
        }
        fn entregar(&mut self, bloco: Bloco) -> Result<(), String> {
            assert!(self.aberta);
        self.passo("entregar")?;
            self.conteudo = Some(bloco.0.clone());
            Ok(())
        }
        fn fechar(&mut self) {
            assert!(std::mem::take(&mut self.aberta));
            self.fechadas += 1;
        }
    }

    #[test]
    fn copia_e_fecha() {
        for antes in [None, Some("antes".to_string())] {
            let mut a = Falsa { conteudo: antes, ..Default::default() };
            assert_eq!(copiar(&mut a, "novo"), Ok(()));
            assert_eq!((a.conteudo.as_deref(), a.vivos.get(), a.fechadas), (Some("novo"), 0, 1));
        }
    }


    /// Falha antes de esvaziar: o erro sai, o texto anterior continua, nada vaza e a área não fica presa.
    #[test]
    fn falha_antes_de_esvaziar_mantem_o_anterior() {
        for falha in ["preparar", "abrir"] {
            let mut a = Falsa { falha, conteudo: Some("antes".into()), ..Default::default() };
            assert_eq!(copiar(&mut a, "novo"), Err(falha.into()));
            assert_eq!((a.conteudo.as_deref(), a.vivos.get(), a.aberta), (Some("antes"), 0, false), "{falha}");
        }
    }

    /// Falha ao esvaziar ou ao entregar: o erro sai e a área não fica presa. Recusada a entrega, a área fica vazia:
    /// o texto anterior não volta (ver o motivo no `copiar`).
    #[test]
    fn falha_depois_do_esvaziar_pode_deixar_vazia() {
        for falha in ["esvaziar", "entregar"] {
            let mut a = Falsa { falha, conteudo: Some("antes".into()), ..Default::default() };
            assert_eq!(copiar(&mut a, "novo"), Err(falha.into()));
            let esperado = if falha == "esvaziar" { "antes" } else { "" };
            assert_eq!((a.conteudo.as_deref().unwrap_or(""), a.vivos.get(), a.aberta), (esperado, 0, false), "{falha}");
        }
    }
}
