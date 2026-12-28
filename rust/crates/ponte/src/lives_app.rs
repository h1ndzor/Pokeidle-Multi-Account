//! Estado das lives no app que não é portado do JavaScript: favoritos manuais, leitura do botão
//! Seguir, ordem preferida, alvo de janelas abertas, limite de troca e notificações com ação.
use lives::lives_troca::Seguindo;
use std::collections::{BTreeMap, BTreeSet, HashMap};

/// Como agir quando uma live cai ou uma seguida entra no lugar de uma não seguida.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ModoTroca {
    /// Trocar sozinha e avisar (padrão).
    Auto,
    /// Só avisar; a notificação traz o botão "Trocar".
    Avisar,
}

impl ModoTroca {
    pub fn nome(self) -> &'static str {
        match self {
            ModoTroca::Auto => "auto",
            ModoTroca::Avisar => "notify",
        }
    }

    pub fn de_nome(valor: &str) -> Option<ModoTroca> {
        match valor {
            "auto" => Some(ModoTroca::Auto),
            "notify" => Some(ModoTroca::Avisar),
            _ => None,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TipoPendente {
    /// Havia uma vaga aberta (live caiu ou encerrou).
    Queda,
    /// Uma live não seguida deve ceder a uma seguida que entrou.
    Seguida,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Pendente {
    pub tipo: TipoPendente,
    /// Chave do canal que sai (só no tipo `Seguida`).
    pub saindo: Option<String>,
    /// Chave do canal que entra.
    pub entrando: String,
}

impl Pendente {
    pub fn assinatura(&self) -> String {
        format!("{:?}:{}>{}", self.tipo, self.saindo.as_deref().unwrap_or(""), self.entrando)
    }
}

#[derive(Clone, Debug)]
pub struct AjustesLives {
    pub troca: ModoTroca,
    /// Favoritos marcados à mão na tela: valem como "seguida", sempre.
    pub favoritos: BTreeSet<String>,
    /// O que a leitura da página disse; ausente é `Desconhecido`, nunca "não segue".
    pub seguindo: BTreeMap<String, Seguindo>,
    /// Maior saldo de pontos já lido por canal (os pontos são por canal).
    pub pontos: BTreeMap<String, i64>,
    /// Quantas lives a pessoa quer abertas por plataforma (as que ela abriu; não cresce sozinho).
    pub alvo: BTreeMap<String, usize>,
    /// Última troca de uma não seguida por uma seguida, por plataforma.
    pub ultima_troca: BTreeMap<String, f64>,
    /// Canal que caiu ou falhou, e quando: fica fora da escolha automática por 10 min.
    pub recentes: BTreeMap<String, f64>,
    /// Nome do último canal que caiu/encerrou, por plataforma, para o texto do aviso.
    pub ultima_queda: BTreeMap<String, String>,
    /// Última proposta enviada por plataforma, para não repetir a mesma notificação.
    pub pendente: BTreeMap<String, Pendente>,
    /// Pedido da leitura do botão Seguir → chave do canal da janela.
    pub seguidas: HashMap<u64, String>,
    /// Último pedido de leitura aplicado por chave (resposta velha não sobrescreve a nova).
    pub seguindo_visto: BTreeMap<String, u64>,
    /// Número do próximo pedido de leitura do botão Seguir.
    pub serie: u64,
}

impl Default for AjustesLives {
    fn default() -> Self {
        AjustesLives {
            troca: ModoTroca::Auto,
            favoritos: BTreeSet::new(),
            seguindo: BTreeMap::new(),
            pontos: BTreeMap::new(),
            alvo: BTreeMap::new(),
            ultima_troca: BTreeMap::new(),
            recentes: BTreeMap::new(),
            ultima_queda: BTreeMap::new(),
            pendente: BTreeMap::new(),
            seguidas: HashMap::new(),
            seguindo_visto: BTreeMap::new(),
            serie: 0,
        }
    }
}

impl AjustesLives {
    pub fn seguido(&self, chave: &str) -> bool {
        lives::lives_troca::seguido(chave, &self.favoritos, &self.seguindo)
    }

    pub fn pontos_de(&self, chave: &str) -> Option<i64> {
        self.pontos.get(chave).copied()
    }

    pub fn novo_pedido(&mut self) -> u64 {
        self.serie += 1;
        self.serie
    }

    /// Fechou tudo (desligar, sair ou travar): some o que só valia para as janelas abertas. Favoritos
    /// e o modo de troca são escolhas da pessoa e ficam.
    pub fn parar(&mut self) {
        self.alvo.clear();
        self.recentes.clear();
        self.ultima_queda.clear();
        self.pendente.clear();
        self.ultima_troca.clear();
        self.seguidas.clear();
    }

    /// Saiu das plataformas: a leitura da página não vale mais; o que é manual fica.
    pub fn sair_das_plataformas(&mut self) {
        self.parar();
        self.seguindo.clear();
        self.seguindo_visto.clear();
    }
}
