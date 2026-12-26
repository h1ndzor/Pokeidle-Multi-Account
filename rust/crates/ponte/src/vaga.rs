//! Lugar de uma janela que uma thread cria enquanto outra pode estar fechando o app. Depois de [`Vaga::encerrar`] nada mais
//! entra: quem criou recebe a janela de volta para destruir, e ela nunca fica órfã.
use std::sync::{Mutex, MutexGuard};

pub struct Vaga<T>(Mutex<(Option<T>, bool)>);

impl<T> Default for Vaga<T> {
    fn default() -> Self {
        Vaga(Mutex::new((None, false)))
    }
}

impl<T: Clone> Vaga<T> {
    fn abrir(&self) -> MutexGuard<'_, (Option<T>, bool)> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn ver(&self) -> Option<T> {
        self.abrir().0.clone()
    }

    /// Devolve `t` se o app já está fechando.
    pub fn guardar(&self, t: T) -> Result<(), T> {
        let mut v = self.abrir();
        if v.1 {
            return Err(t);
        }
        v.0 = Some(t);
        Ok(())
    }

    pub fn tirar(&self) -> Option<T> {
        self.abrir().0.take()
    }

    pub fn encerrar(&self) -> Option<T> {
        let mut v = self.abrir();
        v.1 = true;
        v.0.take()
    }
}
