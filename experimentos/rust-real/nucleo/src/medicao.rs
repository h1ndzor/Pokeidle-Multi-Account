//! Contas da medição: ritmo de mensagens do jogo por janela de 10 s e memória. Só números.

pub const SEG_JANELA: u64 = 10;
/// O corte forte do Chromium para páginas escondidas começa depois de 5 min; menos de 6 min é só ensaio.
pub const JANELAS_PROVA: usize = 36;
const JANELAS_5_MIN: usize = 30;

/// Mensagens de WebSocket contadas em 10 s (nunca o conteúdo).
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct Janela {
    pub recebidas: u64,
    pub enviadas: u64,
}

#[derive(Debug, Clone, PartialEq)]
pub enum Veredito {
    /// Sem mensagens com a janela aberta: não dá para comparar.
    SemBase,
    /// Manteve o ritmo, mas o tempo escondido foi curto.
    Ensaio,
    Continuou,
    /// O ritmo caiu ou houve silêncio longo.
    Caiu,
}

pub fn media(janelas: &[Janela], campo: fn(&Janela) -> u64) -> f64 {
    if janelas.is_empty() { 0.0 } else { janelas.iter().map(campo).sum::<u64>() as f64 / janelas.len() as f64 }
}

/// Maior sequência de janelas seguidas sem nenhuma mensagem recebida.
pub fn maior_silencio(janelas: &[Janela]) -> usize {
    janelas.split(|j| j.recebidas > 0).map(<[Janela]>::len).max().unwrap_or(0)
}

/// Compara a janela escondida com a aberta, no total e só no trecho depois de 5 min.
pub fn avaliar(aberta: &[Janela], escondida: &[Janela]) -> Veredito {
    let vivas = aberta.iter().filter(|j| j.recebidas > 0).count();
    if vivas == 0 || vivas * 2 < aberta.len() || escondida.is_empty() {
        return Veredito::SemBase;
    }
    let mantem = |trecho: &[Janela]| {
        media(trecho, |j| j.recebidas) * 2.0 >= media(aberta, |j| j.recebidas)
            && media(trecho, |j| j.enviadas) * 2.0 >= media(aberta, |j| j.enviadas)
    };
    let silencio_ok = maior_silencio(escondida) <= (maior_silencio(aberta) * 2).max(2);
    let depois = escondida.get(JANELAS_5_MIN..).unwrap_or_default();
    if !silencio_ok || !mantem(escondida) || (!depois.is_empty() && !mantem(depois)) {
        Veredito::Caiu
    } else if escondida.len() < JANELAS_PROVA {
        Veredito::Ensaio
    } else {
        Veredito::Continuou
    }
}

/// Soma da memória do app e de todos os processos do navegador embutido, em bytes.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct Memoria {
    pub processos: usize,
    /// Processos que o Windows não deixou medir: com algum, a soma está incompleta.
    pub sem_leitura: usize,
    /// Memória privada em uso (a coluna "Memória" do Gerenciador de Tarefas). None se o Windows não informa.
    pub privada: Option<u64>,
    /// Memória privada reservada (commit).
    pub reservada: u64,
}

impl Memoria {
    pub fn texto(&self) -> String {
        let mb = |b: u64| format!("{:.0} MB", b as f64 / 1_048_576.0);
        if self.processos == 0 {
            return "não consegui medir".into();
        }
        let falta = if self.sem_leitura > 0 { format!(" (INCOMPLETO: {} processos sem leitura)", self.sem_leitura) } else { String::new() };
        let uso = self.privada.map_or("em uso: não informado por este Windows".into(), |p| format!("em uso: {}", mb(p)));
        format!("{uso}; reservada: {}; {} processos{falta}", mb(self.reservada), self.processos)
    }
}

#[cfg(test)]
mod testes {
    use super::*;

    fn j(r: u64, e: u64, n: usize) -> Vec<Janela> {
        vec![Janela { recebidas: r, enviadas: e }; n]
    }

    #[test]
    fn vereditos() {
        assert_eq!(avaliar(&j(0, 0, 6), &j(10, 1, 60)), Veredito::SemBase);
        assert_eq!(avaliar(&[], &j(10, 1, 60)), Veredito::SemBase);
        assert_eq!(avaliar(&j(10, 1, 6), &[]), Veredito::SemBase);
        assert_eq!(avaliar(&j(10, 1, 6), &j(9, 1, 60)), Veredito::Continuou);
        assert_eq!(avaliar(&j(10, 1, 6), &j(9, 1, 12)), Veredito::Ensaio);
        assert_eq!(avaliar(&j(10, 1, 6), &j(4, 1, 60)), Veredito::Caiu);
        assert_eq!(avaliar(&j(10, 2, 6), &j(10, 0, 60)), Veredito::Caiu, "página parou de enviar");
    }

    #[test]
    fn silencio_e_queda_depois_de_5_min() {
        let mut meio = j(10, 1, 60);
        meio[20..23].fill(Janela::default());
        assert_eq!(avaliar(&j(10, 1, 6), &meio), Veredito::Caiu);
        let mut fim = j(20, 2, 60);
        fim[30..].fill(Janela { recebidas: 4, enviadas: 2 });
        assert_eq!(avaliar(&j(10, 1, 6), &fim), Veredito::Caiu, "a média geral esconderia a queda");
    }

    #[test]
    fn memoria_incompleta_aparece() {
        let m = Memoria { processos: 3, sem_leitura: 1, privada: Some(200 * 1_048_576), reservada: 300 * 1_048_576 };
        assert_eq!(m.texto(), "em uso: 200 MB; reservada: 300 MB; 3 processos (INCOMPLETO: 1 processos sem leitura)");
        assert_eq!(Memoria::default().texto(), "não consegui medir");
    }
}
