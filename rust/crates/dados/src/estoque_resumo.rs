//! Porta de `src/estoque-resumo.js`: controle do resumo de 6 h fora do estado do jogo. O último
//! envio confirmado e a pendência ficam nas preferências; a tentativa viva fica aqui.
use crate::estoque_monitor::Resumo;
use crate::js::{self, Js};
use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};

const ULTIMO: &str = "estoqueResumoAt";
const PENDENTE: &str = "estoqueResumoTentativaEm";

static SEQUENCIA: AtomicU64 = AtomicU64::new(0); // tokens únicos no processo inteiro

/// Gravação das preferências e registro de aviso, por conta de quem chama.
pub trait Persistencia {
    fn gravar(&mut self, prefs: &Js) -> Result<(), ()>;
    /// Só o motivo, nunca dado sensível.
    fn avisar(&mut self, aviso: &str);
}

fn horario(valor: Option<f64>) -> Option<f64> {
    valor.filter(|v| js::inteiro_seguro(*v) && *v > 0.0)
}

/// `prefs.chave?.[id]`.
fn ler(prefs: &Js, chave: &str, id: i64) -> Option<f64> {
    match prefs.get(chave)? {
        Js::Arr(itens) => itens.get(usize::try_from(id).ok()?)?.as_num(),
        objeto => objeto.get(&id.to_string())?.as_num(),
    }
}

/// Define a posição `id` de uma lista já garantida por [`garantir_listas`].
fn definir(prefs: &mut Js, chave: &str, id: usize, valor: f64) {
    let Some(Js::Arr(itens)) = prefs.get(chave) else { return };
    let mut lista = itens.clone();
    if lista.len() <= id {
        lista.resize(id + 1, Js::Null); // buraco de lista vira null no JSON
    }
    lista[id] = valor.into();
    prefs.set(chave, Js::Arr(lista));
}

/// Cria a lista de quatro zeros quando a chave falta ou não é lista.
fn garantir_listas(prefs: &mut Js) {
    for chave in [ULTIMO, PENDENTE] {
        if !matches!(prefs.get(chave), Some(Js::Arr(_))) {
            prefs.set(chave, Js::Arr(vec![Js::Num(0.0); 4]));
        }
    }
}

fn persistir(prefs: &Js, disco: &mut dyn Persistencia, aviso: &str) {
    if disco.gravar(prefs).is_err() {
        disco.avisar(aviso);
    }
}

#[derive(Debug, Default)]
pub struct ResumoEstoque {
    em_voo: HashMap<i64, u64>,
}

impl ResumoEstoque {
    pub fn marcar_tentativa(&mut self, prefs: &mut Js, id: i64, ts: f64, disco: &mut dyn Persistencia) -> Option<u64> {
        if !(0..=3).contains(&id) || !js::inteiro_seguro(ts) || ts <= 0.0 || self.em_voo.contains_key(&id) {
            return None;
        }
        garantir_listas(prefs);
        definir(prefs, PENDENTE, id as usize, ts);
        let token = SEQUENCIA.fetch_add(1, Ordering::Relaxed) + 1;
        self.em_voo.insert(id, token);
        persistir(prefs, disco, "a tentativa de envio");
        Some(token)
    }

    /// Só o token da tentativa viva resolve; retorno repetido ou antigo devolve `false`.
    pub fn confirmar(
        &mut self,
        prefs: &mut Js,
        id: i64,
        token: Option<u64>,
        ok: bool,
        agora: f64,
        disco: &mut dyn Persistencia,
    ) -> bool {
        if token.is_none() || self.em_voo.get(&id).copied() != token {
            return false;
        }
        self.em_voo.remove(&id);
        if !ok || !js::inteiro_seguro(agora) || agora <= 0.0 {
            return true; // a pendência gravada continua
        }
        garantir_listas(prefs);
        definir(prefs, ULTIMO, id as usize, agora);
        definir(prefs, PENDENTE, id as usize, 0.0);
        persistir(prefs, disco, "o horário do último envio");
        true
    }

    pub fn em_voo(&self, id: i64) -> bool {
        self.em_voo.contains_key(&id)
    }

    pub fn ultimo_de(&self, prefs: &Js, id: i64) -> Option<f64> {
        horario(ler(prefs, ULTIMO, id))
    }

    pub fn pendente_de(&self, prefs: &Js, id: i64) -> Option<f64> {
        horario(ler(prefs, PENDENTE, id))
    }

    /// Contrato de uma leitura para uma conta. Quem monta informa o opt-in, o destino e o silêncio.
    pub fn contrato<'a>(&'a mut self, prefs: &'a mut Js, id: i64, disco: &'a mut dyn Persistencia) -> Contrato<'a> {
        Contrato {
            ligado: false,
            destino_ok: Ok(true),
            silenciado: Ok(false),
            ultimo: self.ultimo_de(prefs, id),
            pendente_em: self.pendente_de(prefs, id),
            em_voo: self.em_voo(id),
            id,
            resumo: self,
            prefs,
            disco,
        }
    }
}

pub struct Contrato<'a> {
    pub ligado: bool,
    pub destino_ok: Result<bool, ()>,
    pub silenciado: Result<bool, ()>,
    ultimo: Option<f64>,
    pendente_em: Option<f64>,
    em_voo: bool,
    id: i64,
    resumo: &'a mut ResumoEstoque,
    prefs: &'a mut Js,
    disco: &'a mut dyn Persistencia,
}

impl Resumo for Contrato<'_> {
    fn ligado(&self) -> bool {
        self.ligado
    }
    fn ultimo(&self) -> Option<f64> {
        self.ultimo
    }
    fn pendente_em(&self) -> Option<f64> {
        self.pendente_em
    }
    fn em_voo(&self) -> bool {
        self.em_voo
    }
    fn destino_ok(&self) -> Result<bool, ()> {
        self.destino_ok
    }
    fn silenciado(&self) -> Result<bool, ()> {
        self.silenciado
    }
    fn marcar_tentativa(&mut self, ts: f64) -> Option<u64> {
        self.resumo.marcar_tentativa(self.prefs, self.id, ts, self.disco)
    }
}
