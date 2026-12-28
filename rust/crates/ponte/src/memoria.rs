//! Para onde vai a memória do programa, e as alavancas que a reduzem sem frear o jogo nem as lives.
//!
//! Quem lê o Windows e o WebView2 é `rust/app`; aqui ficam só as regras e as contas, para dar teste fora do Windows:
//! - em que grupo entra cada processo (contas, telas, navegador das contas, lives, navegador das lives, programa);
//! - quando uma página pode pedir ao WebView2 o nível de memória baixo;
//! - quais opções das lives escondidas valem com as alavancas ligadas;
//! - o texto do relatório de memória, sem nenhum dado pessoal: nada de nomes, nicks, canais, endereços ou pastas.
//!
//! Memória aqui é a de cada processo que está na RAM e é só dele (`PrivateWorkingSetSize`), a mesma coluna "Memória" do
//! Gerenciador de Tarefas. A soma de todos é o que o programa ocupa de RAM física. O que o Windows tirou da RAM (arquivo de
//! paginação) não entra: é por isso que o nível baixo do WebView2 aparece aqui como queda.
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};

/// Variável do ambiente que desliga TODAS as alavancas (para comparar, ou se alguma atrapalhar): `POKEIDLE_RAM=padrao`.
pub const VARIAVEL: &str = "POKEIDLE_RAM";
/// O valor que desliga.
pub const SEM_ALAVANCAS: &str = "padrao";

/// As alavancas valem, a menos que a variável diga `padrao` (maiúsculas e espaços não importam).
pub fn alavancas_ligadas(valor: Option<&str>) -> bool {
    !valor.is_some_and(|v| v.trim().eq_ignore_ascii_case(SEM_ALAVANCAS))
}

/// Argumento a mais do navegador das contas e das telas: páginas do MESMO site e do MESMO perfil dividem um processo.
/// Na prática junta as 10 telas do app (e o relatório flutuante), que hoje têm um processo cada. Não junta contas: cada conta é
/// um perfil, e o navegador nunca põe dois perfis no mesmo processo. Não junta sites diferentes: o isolamento de sites continua
/// como está. As lives ficam de fora (ver [`ARGUMENTOS_DAS_LIVES`]).
pub const ARGUMENTO_DAS_CONTAS: &str = "--process-per-site";
/// O navegador das lives não ganha argumento: duas lives da mesma plataforma no mesmo processo dividiriam a thread principal,
/// e uma live travada levaria a outra junto. Fica para quando houver medida no Windows com as páginas de verdade.
pub const ARGUMENTOS_DAS_LIVES: &str = "";

/// Nível de memória que uma página pede ao WebView2 (`MemoryUsageTargetLevel`). Baixo não suspende nem congela nada: a página
/// continua rodando, e o navegador devolve caches e memória que ela não está usando. A volta para a tela pode ser mais lenta.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Nivel {
    Normal,
    Baixo,
}

/// Uma conta do jogo pede o nível baixo só com as alavancas ligadas e fora de vista: janela minimizada ou escondida, conta fora
/// da área (modo foco ou modo leve) ou jogos escondidos. Na dúvida sobre a janela, quem chama diz "à vista".
pub fn nivel_da_conta(alavancas: bool, a_vista: bool) -> Nivel {
    if alavancas && !a_vista { Nivel::Baixo } else { Nivel::Normal }
}

/// A janela de uma live fica sempre escondida; a de entrada (login) aparece e fica no normal.
pub fn nivel_da_live(alavancas: bool, entrada: bool) -> Nivel {
    nivel_da_conta(alavancas, entrada)
}

/// As opções que a janela de uma live escondida recebe. Com as alavancas ligadas: qualidade 160p, imagens bloqueadas e chat
/// escondido, porque ninguém vê essas janelas. Nada disso tira a live do ar nem para o vídeo: os pontos dependem de o vídeo
/// estar tocando, não da qualidade, das imagens ou do chat. O chat continua à vista se a pessoa ligou "mostrar o saldo": o
/// saldo da Twitch fica na coluna do chat, e esconder o lugar dele ainda não foi conferido numa página de verdade.
/// `opcoes` None é a janela de entrada (login): nada muda nela, nem a qualidade.
pub fn opcoes_das_lives(alavancas: bool, quality160: bool, opcoes: Option<&Value>) -> (bool, Option<Value>) {
    match opcoes {
        Some(o) if alavancas && o.is_object() => {
            let mut o = o.clone();
            o["saveData"] = Value::Bool(true);
            if o["mostrarPontos"] != true {
                o["hideChat"] = Value::Bool(true);
            }
            (true, Some(o))
        }
        _ => (quality160, opcoes.cloned()),
    }
}

/// De qual navegador embutido o processo é. O programa em si é o `.exe`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum Origem {
    Contas,
    Lives,
    Programa,
}

/// O tipo de processo que o WebView2 informa (`COREWEBVIEW2_PROCESS_KIND`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum Tipo {
    Principal,
    Pagina,
    PlacaDeVideo,
    Auxiliar,
    Outro,
}

impl Tipo {
    /// 0 navegador, 1 página, 2 auxiliar (rede, áudio…), 3 ajudante da caixa de areia, 4 placa de vídeo, 5 e 6 plugins antigos.
    pub fn do_webview2(tipo: i32) -> Tipo {
        match tipo {
            0 => Tipo::Principal,
            1 => Tipo::Pagina,
            2 | 3 => Tipo::Auxiliar,
            4 => Tipo::PlacaDeVideo,
            _ => Tipo::Outro,
        }
    }

    fn nome(self) -> &'static str {
        match self {
            Tipo::Principal => "principal",
            Tipo::Pagina => "página",
            Tipo::PlacaDeVideo => "placa de vídeo",
            Tipo::Auxiliar => "auxiliar",
            Tipo::Outro => "outro",
        }
    }
}

/// De quem é a página que o processo mostra (inclusive quadros de dentro dela).
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum Dono {
    Conta(usize),
    Tela,
    /// A ficha da janela da live.
    Live(u64),
}

/// Um processo medido. `tipo` None: o WebView2 não disse. `memoria` None: o Windows não disse (não é zero).
#[derive(Debug, Clone, PartialEq)]
pub struct Peca {
    pub pid: u32,
    pub origem: Origem,
    pub tipo: Option<Tipo>,
    pub donos: Vec<Dono>,
    pub memoria: Option<u64>,
}

/// O grupo em que cada processo entra. A ordem é a do relatório.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum Grupo {
    Conta(usize),
    Telas,
    /// Processo principal, placa de vídeo, rede e auxiliares das contas e das telas, e página sem dono conhecido.
    NavegadorDasContas,
    Live(u64),
    /// O mesmo, do navegador das lives, inclusive a página de uma live ainda abrindo e a janela de entrada.
    NavegadorDasLives,
    Programa,
}

/// Página com um dono só vai para ele. Página com donos de tipos diferentes, ou sem dono, fica com o navegador: dividir por
/// palpite seria inventar número.
pub fn grupo(p: &Peca) -> Grupo {
    let um: BTreeSet<Dono> = p.donos.iter().copied().collect();
    let pagina = p.tipo == Some(Tipo::Pagina);
    match p.origem {
        Origem::Programa => Grupo::Programa,
        Origem::Contas => match (pagina, um.len(), um.iter().next()) {
            (true, 1, Some(Dono::Conta(i))) => Grupo::Conta(*i),
            (true, _, _) if !um.is_empty() && um.iter().all(|d| *d == Dono::Tela) => Grupo::Telas,
            _ => Grupo::NavegadorDasContas,
        },
        Origem::Lives => match (pagina, um.len(), um.iter().next()) {
            (true, 1, Some(Dono::Live(f))) => Grupo::Live(*f),
            _ => Grupo::NavegadorDasLives,
        },
    }
}

/// Soma de um grupo. `sem_dado` conta os processos sem memória informada: com algum, o total do grupo é "pelo menos".
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Soma {
    pub processos: usize,
    pub bytes: u64,
    pub sem_dado: usize,
}

impl Soma {
    fn somar(&mut self, p: &Peca) {
        self.processos += 1;
        match p.memoria {
            Some(b) => self.bytes = self.bytes.saturating_add(b),
            None => self.sem_dado += 1,
        }
    }

    fn juntar(&mut self, s: &Soma) {
        self.processos += s.processos;
        self.bytes = self.bytes.saturating_add(s.bytes);
        self.sem_dado += s.sem_dado;
    }

    /// Megabytes, só se todos os processos informaram. None também com zero processos: nada medido não é zero.
    pub fn mb(&self) -> Option<f64> {
        (self.processos > 0 && self.sem_dado == 0).then(|| self.bytes as f64 / 1_048_576.0)
    }

    /// Para a conferência da CI: megabytes com uma casa (None se faltou dado), processos e quantos sem dado.
    pub fn json(&self) -> Value {
        json!({ "mb": self.mb().map(|m| (m * 10.0).round() / 10.0), "processos": self.processos, "semDado": self.sem_dado })
    }

    /// "123 MB", "pelo menos 123 MB (1 sem dado)" ou "nenhum processo".
    pub fn texto(&self) -> String {
        let mb = (self.bytes as f64 / 1_048_576.0).round();
        let n = plural(self.processos, "processo", "processos");
        match (self.processos, self.sem_dado) {
            (0, _) => "nenhum processo".into(),
            (_, 0) => format!("{mb:.0} MB em {n}"),
            (_, k) => format!("pelo menos {mb:.0} MB em {n} ({} sem dado do Windows)", k),
        }
    }
}

fn plural(n: usize, um: &str, varios: &str) -> String {
    format!("{n} {}", if n == 1 { um } else { varios })
}

/// Os grupos e o total. Um mesmo processo informado duas vezes conta uma vez só (vale a primeira).
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Resumo {
    pub grupos: BTreeMap<Grupo, Soma>,
    pub total: Soma,
    /// Quantos processos de cada tipo, por navegador.
    pub tipos: BTreeMap<(Origem, Option<Tipo>), usize>,
}

impl Resumo {
    pub fn de(pecas: &[Peca]) -> Resumo {
        let mut r = Resumo::default();
        let mut vistos = BTreeSet::new();
        for p in pecas.iter().filter(|p| vistos.insert(p.pid)) {
            r.grupos.entry(grupo(p)).or_default().somar(p);
            r.total.somar(p);
            *r.tipos.entry((p.origem, p.tipo)).or_default() += 1;
        }
        r
    }

    pub fn soma(&self, g: Grupo) -> Soma {
        self.grupos.get(&g).copied().unwrap_or_default()
    }

    /// Soma de vários grupos.
    pub fn de_grupos(&self, quais: impl Fn(Grupo) -> bool) -> Soma {
        let mut s = Soma::default();
        self.grupos.iter().filter(|(g, _)| quais(**g)).for_each(|(_, x)| s.juntar(x));
        s
    }
}

/// Uma janela de live na hora da medida. A plataforma só pode ser "twitch" ou "kick"; o resto vira "outra".
#[derive(Debug, Clone, PartialEq)]
pub struct LiveMedida {
    pub ficha: u64,
    pub plataforma: &'static str,
    pub entrada: bool,
    pub nivel: Option<Nivel>,
}

/// O nome da plataforma que pode sair no relatório. Nunca o canal.
pub fn plataforma(alvo: &Value) -> &'static str {
    match alvo.get("platform").and_then(Value::as_str) {
        Some("twitch") => "twitch",
        Some("kick") => "kick",
        _ => "outra",
    }
}

/// Tudo que o app mediu de uma vez.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Amostra {
    pub pecas: Vec<Peca>,
    /// O nível que cada conta pediu por último (None: ainda não pediu, ou o WebView2 não aceitou).
    pub niveis: [Option<Nivel>; crate::nucleo::CONTAS],
    /// A conta está na área visível agora?
    pub a_vista: [bool; crate::nucleo::CONTAS],
    pub lives: Vec<LiveMedida>,
    /// RAM livre que o Windows informa, em bytes.
    pub livre: Option<f64>,
}

/// Os grupos em JSON, para a medição da CI comparar com e sem as alavancas. Só números e níveis.
pub fn resumo_json(a: &Amostra) -> Value {
    let r = Resumo::de(&a.pecas);
    let nivel = |n: Option<Nivel>| match n {
        Some(Nivel::Baixo) => "baixo",
        Some(Nivel::Normal) => "normal",
        None => "—",
    };
    json!({
        "total": r.total.json(),
        "contas": r.de_grupos(|g| matches!(g, Grupo::Conta(_))).json(),
        "porConta": (0..crate::nucleo::CONTAS).map(|i| r.soma(Grupo::Conta(i)).json()).collect::<Vec<_>>(),
        "telas": r.soma(Grupo::Telas).json(),
        "navegadorContas": r.soma(Grupo::NavegadorDasContas).json(),
        "lives": r.de_grupos(|g| matches!(g, Grupo::Live(_) | Grupo::NavegadorDasLives)).json(),
        "navegadorLives": r.soma(Grupo::NavegadorDasLives).json(),
        "programa": r.soma(Grupo::Programa).json(),
        "niveisContas": a.niveis.iter().map(|n| nivel(*n)).collect::<Vec<_>>(),
        "niveisLives": a.lives.iter().filter(|l| !l.entrada).map(|l| nivel(l.nivel)).collect::<Vec<_>>(),
    })
}

/// O que o relatório conta além dos números. Nada pessoal.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Situacao {
    pub versao: String,
    pub alavancas: bool,
    /// Segundos desde a medida; None: nenhuma ainda.
    pub idade: Option<f64>,
    pub ram_total: Option<f64>,
    /// Quantas contas estão em uso e quais delas estão ligadas.
    pub contas: Vec<bool>,
    /// Opções que valem nas lives escondidas agora: 160p, imagens bloqueadas e chat escondido.
    pub opcoes_lives: Option<(bool, bool, bool)>,
}

fn gb(bytes: f64) -> String {
    format!("{:.1} GB", bytes / 1_073_741_824.0)
}

fn sim_nao(b: bool) -> &'static str {
    if b { "sim" } else { "não" }
}

fn nivel(n: Option<Nivel>) -> &'static str {
    match n {
        Some(Nivel::Baixo) => "memória baixa pedida",
        Some(Nivel::Normal) => "memória normal",
        None => "nível não confirmado",
    }
}

/// O texto do relatório de memória. Só números, estados e frases fixas do programa.
pub fn relatorio(amostra: Option<&Amostra>, s: &Situacao) -> String {
    let mut l = vec![format!("Relatório de memória do PokeIdle Multi em Rust {}", s.versao)];
    l.push(format!(
        "Economia de memória: {}.",
        if s.alavancas { "ligada (para comparar sem ela, abra o programa com POKEIDLE_RAM=padrao)" } else { "DESLIGADA por POKEIDLE_RAM=padrao" }
    ));
    let (Some(a), Some(idade)) = (amostra, s.idade) else {
        l.push("Ainda não há medida. Deixe a janela aberta, com a barra de baixo à vista, por alguns segundos e copie de novo.".into());
        l.push("Fim do relatório.".into());
        return l.join("\n");
    };
    l.push(format!("Medido há {:.0} s. Cada número é a memória só daquele processo na RAM (a coluna \"Memória\" do Gerenciador de Tarefas).", idade.max(0.0)));
    match (s.ram_total, a.livre) {
        (Some(t), Some(f)) => l.push(format!("RAM do computador: {}, livre agora: {}.", gb(t), gb(f))),
        (Some(t), None) => l.push(format!("RAM do computador: {}; a livre o Windows não informou.", gb(t))),
        _ => l.push("RAM do computador: o Windows não informou.".into()),
    }
    let r = Resumo::de(&a.pecas);
    // Lives abertas com os processos delas ainda sem medida: a lista do navegador das lives chega assíncrona (a resposta
    // entra numa medida seguinte e vence depressa). Sem ela, o total não pode parecer completo nem as lives "nenhum processo".
    let lives_por_medir =
      !a.lives.is_empty() && r.de_grupos(|g| matches!(g, Grupo::Live(_) | Grupo::NavegadorDasLives)).processos == 0;
    let bruto = r.total.texto();
    let total = if lives_por_medir && r.total.processos > 0 && !bruto.starts_with("pelo menos") {
      format!("pelo menos {bruto}")
    } else {
      bruto
    };
    l.push(String::new());
    l.push(format!("Total do programa: {total}."));
    let contas = r.de_grupos(|g| matches!(g, Grupo::Conta(_)));
    l.push(format!("- Contas do jogo: {}.", contas.texto()));
    for (i, ligada) in s.contas.iter().enumerate() {
        let onde = if !ligada { "desligada (página vazia)" } else if a.a_vista[i] { "à vista" } else { "fora de vista" };
        l.push(format!("  - Conta {}: {onde}, {}: {}.", i + 1, nivel(a.niveis[i]), r.soma(Grupo::Conta(i)).texto()));
    }
    l.push(format!("- Telas do app (barra, painéis, cartões, relatório): {}.", r.soma(Grupo::Telas).texto()));
    l.push(format!("- Navegador das contas e telas (principal, placa de vídeo, rede, auxiliares): {}.", r.soma(Grupo::NavegadorDasContas).texto()));
    let lives = r.de_grupos(|g| matches!(g, Grupo::Live(_) | Grupo::NavegadorDasLives));
    let das_lives = if lives_por_medir {
      format!("{}, processos ainda não medidos", plural(a.lives.len(), "janela aberta", "janelas abertas"))
    } else {
      lives.texto()
    };
    l.push(format!("- Lives: {das_lives}."));
    let mut janelas: Vec<&LiveMedida> = a.lives.iter().collect();
    janelas.sort_by_key(|j| j.ficha);
    for (n, j) in janelas.iter().enumerate() {
        let tipo = if j.entrada { "janela de entrada" } else { "escondida" };
        l.push(format!("  - Live {} ({}, {tipo}, {}): {}.", n + 1, j.plataforma, nivel(j.nivel), r.soma(Grupo::Live(j.ficha)).texto()));
    }
    l.push(format!("  - Navegador das lives (principal, placa de vídeo, rede, auxiliares e páginas abrindo): {}.", r.soma(Grupo::NavegadorDasLives).texto()));
    let contar = |p: &str| janelas.iter().filter(|j| !j.entrada && j.plataforma == p).count();
    let mut abertas = format!("  - Abertas: {} da Twitch, {} da Kick.", contar("twitch"), contar("kick"));
    if let Some((q, d, c)) = s.opcoes_lives {
        abertas.push_str(&format!(" Valendo agora: qualidade 160p {}, imagens bloqueadas {}, chat escondido {}.", sim_nao(q), sim_nao(d), sim_nao(c)));
    }
    l.push(abertas);
    l.push(format!("- O próprio programa: {}.", r.soma(Grupo::Programa).texto()));
    l.push(String::new());
    let tipos: Vec<String> = [(Origem::Contas, "contas e telas"), (Origem::Lives, "lives")]
        .iter()
        .map(|(o, nome)| {
            let partes: Vec<String> = r.tipos.iter().filter(|((x, _), _)| x == o).map(|((_, t), n)| format!("{} {}", n, t.map_or("sem tipo", Tipo::nome))).collect();
            if partes.is_empty() { format!("{nome}: nenhum") } else { format!("{nome}: {}", partes.join(", ")) }
        })
        .collect();
    l.push(format!("Processos por tipo. {}.", tipos.join("; ")));
    l.push("Fim do relatório.".into());
    l.join("\n")
}

#[cfg(test)]
mod testes {
    use super::*;
    use serde_json::json;

    const MB: u64 = 1_048_576;

    fn peca(pid: u32, origem: Origem, tipo: Option<Tipo>, donos: &[Dono], mb: Option<u64>) -> Peca {
        Peca { pid, origem, tipo, donos: donos.to_vec(), memoria: mb.map(|m| m * MB) }
    }

    #[test]
    fn variavel_so_desliga_com_padrao() {
        assert!(alavancas_ligadas(None));
        assert!(alavancas_ligadas(Some("")));
        assert!(alavancas_ligadas(Some("1")));
        assert!(alavancas_ligadas(Some("desligar")), "só o valor documentado desliga");
        for v in ["padrao", "PADRAO", " padrao ", "Padrao"] {
            assert!(!alavancas_ligadas(Some(v)), "{v}");
        }
    }

    #[test]
    fn nivel_baixo_so_fora_de_vista_e_com_alavancas() {
        assert_eq!(nivel_da_conta(true, true), Nivel::Normal);
        assert_eq!(nivel_da_conta(true, false), Nivel::Baixo);
        assert_eq!(nivel_da_conta(false, false), Nivel::Normal);
        assert_eq!(nivel_da_live(true, false), Nivel::Baixo);
        assert_eq!(nivel_da_live(true, true), Nivel::Normal, "a entrada aparece para a pessoa entrar");
        assert_eq!(nivel_da_live(false, false), Nivel::Normal);
    }

    #[test]
    fn lives_escondidas_ficam_no_minimo_e_a_entrada_nao_muda() {
        let cfg = json!({ "quality160": false, "saveData": false, "hideChat": false, "mostrarPontos": false, "maxTwitch": 1 });
        let (q, o) = opcoes_das_lives(true, false, Some(&cfg));
        let o = o.unwrap();
        assert!(q);
        assert_eq!((&o["saveData"], &o["hideChat"], &o["maxTwitch"]), (&json!(true), &json!(true), &json!(1)));
        // Sem alavancas, como a pessoa escolheu.
        assert_eq!(opcoes_das_lives(false, false, Some(&cfg)), (false, Some(cfg.clone())));
        // Entrada: nada muda, nem a qualidade.
        assert_eq!(opcoes_das_lives(true, false, None), (false, None));
        // Com o saldo à vista, o chat fica como a pessoa escolheu.
        let saldo = json!({ "quality160": false, "saveData": false, "hideChat": false, "mostrarPontos": true });
        let (_, o) = opcoes_das_lives(true, false, Some(&saldo));
        assert_eq!((&o.as_ref().unwrap()["saveData"], &o.as_ref().unwrap()["hideChat"]), (&json!(true), &json!(false)));
        let ja = json!({ "hideChat": true, "mostrarPontos": true });
        assert_eq!(opcoes_das_lives(true, false, Some(&ja)).1.unwrap()["hideChat"], json!(true), "nunca mostra o que a pessoa escondeu");
        // Valor que não é objeto não ganha campo.
        assert_eq!(opcoes_das_lives(true, false, Some(&json!(null))), (false, Some(json!(null))));
    }

    #[test]
    fn cada_processo_vai_para_um_grupo_e_ninguem_conta_duas_vezes() {
        use Dono::*;
        let pecas = vec![
            peca(1, Origem::Contas, Some(Tipo::Principal), &[], Some(80)),
            peca(2, Origem::Contas, Some(Tipo::PlacaDeVideo), &[], Some(120)),
            peca(10, Origem::Contas, Some(Tipo::Pagina), &[Conta(0)], Some(300)),
            peca(11, Origem::Contas, Some(Tipo::Pagina), &[Conta(1), Conta(1)], Some(250)),
            // Um quadro de outro site dentro da conta 2.
            peca(12, Origem::Contas, Some(Tipo::Pagina), &[Conta(1)], Some(40)),
            peca(20, Origem::Contas, Some(Tipo::Pagina), &[Tela, Tela], Some(60)),
            // Página reserva do navegador, sem dono ainda.
            peca(21, Origem::Contas, Some(Tipo::Pagina), &[], Some(15)),
            // Donos de tipos diferentes: não se divide por palpite.
            peca(22, Origem::Contas, Some(Tipo::Pagina), &[Conta(2), Tela], Some(30)),
            peca(30, Origem::Lives, Some(Tipo::Principal), &[], Some(70)),
            peca(31, Origem::Lives, Some(Tipo::Pagina), &[Live(7)], Some(200)),
            peca(32, Origem::Lives, Some(Tipo::Pagina), &[Live(7), Live(8)], Some(210)),
            peca(40, Origem::Programa, None, &[], Some(25)),
            // Repetido: não soma de novo.
            peca(10, Origem::Contas, Some(Tipo::Pagina), &[Conta(0)], Some(300)),
            // Um não-página que diz ter dono continua do navegador.
            peca(3, Origem::Contas, Some(Tipo::Auxiliar), &[Conta(0)], Some(10)),
        ];
        let r = Resumo::de(&pecas);
        let mb = |g| r.soma(g).mb();
        assert_eq!(mb(Grupo::Conta(0)), Some(300.0));
        assert_eq!(mb(Grupo::Conta(1)), Some(290.0));
        assert_eq!(mb(Grupo::Conta(2)), None, "nenhum processo não é zero");
        assert_eq!(mb(Grupo::Telas), Some(60.0));
        assert_eq!(mb(Grupo::NavegadorDasContas), Some(80.0 + 120.0 + 15.0 + 30.0 + 10.0));
        assert_eq!(mb(Grupo::Live(7)), Some(200.0));
        assert_eq!(mb(Grupo::NavegadorDasLives), Some(280.0));
        assert_eq!(mb(Grupo::Programa), Some(25.0));
        assert_eq!(r.total.processos, 13);
        assert_eq!(r.total.mb(), Some(1410.0));
        let soma: u64 = r.grupos.values().map(|s| s.bytes).sum();
        assert_eq!(soma, r.total.bytes, "os grupos somam o total");
    }

    #[test]
    fn sem_dado_nao_vira_total_menor() {
        let r = Resumo::de(&[peca(1, Origem::Contas, Some(Tipo::Pagina), &[Dono::Conta(0)], Some(100)), peca(2, Origem::Contas, Some(Tipo::Pagina), &[Dono::Conta(0)], None)]);
        assert_eq!(r.soma(Grupo::Conta(0)).mb(), None);
        assert_eq!(r.total.mb(), None);
        assert_eq!(r.total.texto(), "pelo menos 100 MB em 2 processos (1 sem dado do Windows)");
        assert_eq!(Soma::default().texto(), "nenhum processo");
        assert_eq!(Resumo::de(&[peca(1, Origem::Programa, None, &[], Some(0))]).total.mb(), Some(0.0), "zero medido é zero");
    }

    #[test]
    fn resumo_json_separa_os_grupos() {
        let j = resumo_json(&amostra());
        assert_eq!(j["total"], json!({ "mb": null, "processos": 7, "semDado": 1 }));
        assert_eq!(j["porConta"][0], json!({ "mb": 300.0, "processos": 1, "semDado": 0 }));
        assert_eq!(j["porConta"][3], json!({ "mb": null, "processos": 0, "semDado": 0 }));
        assert_eq!(j["telas"]["mb"], json!(60.0));
        assert_eq!(j["lives"], json!({ "mb": 270.0, "processos": 2, "semDado": 0 }));
        assert_eq!(j["navegadorLives"]["mb"], json!(70.0));
        assert_eq!(j["niveisContas"], json!(["normal", "baixo", "—", "—"]));
        assert_eq!(j["niveisLives"], json!(["baixo", "baixo"]));
    }

    #[test]
    fn tipo_do_webview2() {
        assert_eq!([0, 1, 2, 3, 4, 5, 6, 99].map(Tipo::do_webview2), [Tipo::Principal, Tipo::Pagina, Tipo::Auxiliar, Tipo::Auxiliar, Tipo::PlacaDeVideo, Tipo::Outro, Tipo::Outro, Tipo::Outro]);
    }

    #[test]
    fn plataforma_nunca_e_o_canal() {
        assert_eq!(plataforma(&json!({ "platform": "twitch", "channel": "fulano" })), "twitch");
        assert_eq!(plataforma(&json!({ "platform": "kick" })), "kick");
        assert_eq!(plataforma(&json!({ "platform": "fulano" })), "outra");
        assert_eq!(plataforma(&json!(null)), "outra");
    }

    fn amostra() -> Amostra {
        use Dono::*;
        Amostra {
            pecas: vec![
                peca(1, Origem::Contas, Some(Tipo::Principal), &[], Some(80)),
                peca(10, Origem::Contas, Some(Tipo::Pagina), &[Conta(0)], Some(300)),
                peca(11, Origem::Contas, Some(Tipo::Pagina), &[Conta(1)], None),
                peca(20, Origem::Contas, Some(Tipo::Pagina), &[Tela], Some(60)),
                peca(31, Origem::Lives, Some(Tipo::Pagina), &[Live(5)], Some(200)),
                peca(30, Origem::Lives, Some(Tipo::Principal), &[], Some(70)),
                peca(40, Origem::Programa, None, &[], Some(25)),
            ],
            niveis: [Some(Nivel::Normal), Some(Nivel::Baixo), None, None],
            a_vista: [true, false, false, false],
            lives: vec![
                LiveMedida { ficha: 9, plataforma: "kick", entrada: false, nivel: Some(Nivel::Baixo) },
                LiveMedida { ficha: 5, plataforma: "twitch", entrada: false, nivel: Some(Nivel::Baixo) },
            ],
            livre: Some(8.0 * 1_073_741_824.0),
        }
    }

    #[test]
    fn relatorio_tem_os_grupos_e_nada_pessoal() {
        let s = Situacao { versao: "0.1.0".into(), alavancas: true, idade: Some(2.4), ram_total: Some(16.0 * 1_073_741_824.0), contas: vec![true, true, false], opcoes_lives: Some((true, true, true)) };
        let t = relatorio(Some(&amostra()), &s);
        for trecho in [
            "Relatório de memória do PokeIdle Multi em Rust 0.1.0",
            "Economia de memória: ligada",
            "Medido há 2 s.",
            "RAM do computador: 16.0 GB, livre agora: 8.0 GB.",
            "Total do programa: pelo menos 735 MB em 7 processos (1 sem dado do Windows).",
            "- Contas do jogo: pelo menos 300 MB em 2 processos (1 sem dado do Windows).",
            "  - Conta 1: à vista, memória normal: 300 MB em 1 processo.",
            "  - Conta 2: fora de vista, memória baixa pedida: pelo menos 0 MB em 1 processo (1 sem dado do Windows).",
            "  - Conta 3: desligada (página vazia), nível não confirmado: nenhum processo.",
            "- Telas do app (barra, painéis, cartões, relatório): 60 MB em 1 processo.",
            "- Navegador das contas e telas (principal, placa de vídeo, rede, auxiliares): 80 MB em 1 processo.",
            "- Lives: 270 MB em 2 processos.",
            "  - Live 1 (twitch, escondida, memória baixa pedida): 200 MB em 1 processo.",
            "  - Live 2 (kick, escondida, memória baixa pedida): nenhum processo.",
            "  - Abertas: 1 da Twitch, 1 da Kick. Valendo agora: qualidade 160p sim, imagens bloqueadas sim, chat escondido sim.",
            "- O próprio programa: 25 MB em 1 processo.",
            "Processos por tipo. contas e telas: 1 principal, 3 página; lives: 1 principal, 1 página.",
            "Fim do relatório.",
        ] {
            assert!(t.contains(trecho), "faltou {trecho:?} em\n{t}");
        }
        assert!(!t.contains("Conta 4"), "só as contas em uso");
        // Nada que a pessoa escreveu, nem número de processo.
        for proibido in ["fulano", "http", "\\", "pid", " 31 ", " 40 "] {
            assert!(!t.contains(proibido), "{proibido} em\n{t}");
        }
    }

    #[test]
    fn relatorio_sem_medida_e_sem_alavancas_diz_isso() {
        let s = Situacao { versao: "0.1.0".into(), alavancas: false, ..Default::default() };
        let t = relatorio(None, &s);
        assert!(t.contains("DESLIGADA por POKEIDLE_RAM=padrao"));
        assert!(t.contains("Ainda não há medida"));
        assert!(t.ends_with("Fim do relatório."));
        let t = relatorio(Some(&amostra()), &Situacao { idade: Some(1.0), ..s });
        assert!(t.contains("RAM do computador: o Windows não informou."));
        assert!(!t.contains("Valendo agora"), "sem configuração de lives, não inventa opção");
    }

    #[test]
    fn lives_abertas_sem_medida_nao_parecem_total() {
        use Dono::*;
        let s = Situacao { versao: "0.1.0".into(), alavancas: true, idade: Some(2.4), contas: vec![true], ..Default::default() };
        let base = |lives: Vec<LiveMedida>| Amostra {
            pecas: vec![peca(1, Origem::Contas, Some(Tipo::Pagina), &[Conta(0)], Some(300)), peca(2, Origem::Programa, None, &[], Some(25))],
            niveis: [Some(Nivel::Normal), None, None, None],
            a_vista: [true, false, false, false],
            lives,
            livre: None,
        };
        let viva = || vec![LiveMedida { ficha: 9, plataforma: "kick", entrada: false, nivel: Some(Nivel::Baixo) }];
        // Janelas de lives abertas com a lista dos processos delas ainda sem resposta: o total não pode parecer completo.
        let t = relatorio(Some(&base(viva())), &s);
        assert!(t.contains("Total do programa: pelo menos 325 MB em 2 processos."), "{t}");
        assert!(t.contains("- Lives: 1 janela aberta, processos ainda não medidos."), "{t}");
        assert!(!t.contains("- Lives: nenhum processo."), "{t}");
        // Chegou a medida das lives: o número volta a ser exato e o aviso sai.
        let mut medida = base(viva());
        medida.pecas.push(peca(30, Origem::Lives, Some(Tipo::Principal), &[], Some(70)));
        medida.pecas.push(peca(31, Origem::Lives, Some(Tipo::Pagina), &[Live(9)], Some(200)));
        let t = relatorio(Some(&medida), &s);
        assert!(t.contains("Total do programa: 595 MB em 4 processos."), "{t}");
        assert!(t.contains("- Lives: 270 MB em 2 processos."), "{t}");
        assert!(!t.contains("ainda não medidos"), "{t}");
        // Sem live aberta, "nenhum processo" segue verdadeiro e nada ganha reserva.
        let t = relatorio(Some(&base(vec![])), &s);
        assert!(t.contains("- Lives: nenhum processo."), "{t}");
        assert!(!t.contains("pelo menos"), "{t}");
    }
}
