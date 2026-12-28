//! Ordem e troca das lives oficiais no app: canais que a pessoa segue primeiro.
//!
//! A ordem é: seguidos no ar (maior saldo de pontos conhecido e, no empate, mais vistas), depois as
//! demais por audiência. Quem é seguido vem dos favoritos marcados à mão na tela (confiável);
//! "desconhecido" nunca vira "não segue".
//!
//! Nada aqui abre janela, rede ou relógio: o modelo recebe listas e devolve escolhas.
use regras::lives_policy::{channel, key, normalize_config, Capacity};
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};

/// Tempo mínimo entre duas trocas de uma live não seguida por uma seguida, por plataforma.
pub const TROCA_MS: f64 = 600_000.0;

/// O que a leitura da página disse sobre o botão Seguir. `Desconhecido` é o padrão e nunca é
/// tratado como "não segue" definitivo.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Seguindo {
    #[default]
    Desconhecido,
    Sim,
    Nao,
}

impl Seguindo {
    pub fn nome(self) -> &'static str {
        match self {
            Seguindo::Sim => "sim",
            Seguindo::Nao => "nao",
            Seguindo::Desconhecido => "desconhecido",
        }
    }
}

/// `true` só quando há prova: favorito manual ou leitura da página dizendo "seguindo".
pub fn seguido(chave: &str, favoritos: &BTreeSet<String>, leitura: &BTreeMap<String, Seguindo>) -> bool {
    favoritos.contains(chave) || leitura.get(chave) == Some(&Seguindo::Sim)
}

fn nome_do_serial(v: &Value) -> String {
    v["channel"].as_str().unwrap_or("").to_string()
}

fn plataforma_de(v: &Value) -> &str {
    v["platform"].as_str().unwrap_or("")
}

fn vistas(v: &Value) -> f64 {
    v["viewers"].as_f64().filter(|n| n.is_finite()).unwrap_or(0.0)
}

/// As linhas de uma plataforma, na ordem de preferência. Empates mantêm a ordem recebida.
pub fn ordenar(
    linhas: &[Value],
    plataforma: &str,
    favoritos: &BTreeSet<String>,
    leitura: &BTreeMap<String, Seguindo>,
    pontos: &BTreeMap<String, i64>,
) -> Vec<Value> {
    let mut da_plataforma: Vec<Value> = linhas.iter().filter(|l| plataforma_de(l) == plataforma).cloned().collect();
    da_plataforma.sort_by(|a, b| {
        let (ka, kb) = (key(a), key(b));
        let (sa, sb) = (seguido(&ka, favoritos, leitura), seguido(&kb, favoritos, leitura));
        if sa != sb {
            return sb.cmp(&sa); // quem é seguido vem antes
        }
        if sa {
            match (pontos.get(&ka).copied(), pontos.get(&kb).copied()) {
                (Some(x), Some(y)) if x != y => return y.cmp(&x),
                (Some(_), None) => return std::cmp::Ordering::Less,
                (None, Some(_)) => return std::cmp::Ordering::Greater,
                _ => {}
            }
        }
        vistas(b).partial_cmp(&vistas(a)).unwrap_or(std::cmp::Ordering::Equal)
    });
    da_plataforma
}

/// `select` com a ordem nova: seguidos primeiro, depois audiência; as vagas por plataforma são as
/// mesmas (`maxTwitch` 0–2, `maxKick` 0–4, e o teto antigo `max`).
pub fn selecionar(
    config: &Value,
    linhas: &[Value],
    ativos: &[Value],
    favoritos: &BTreeSet<String>,
    leitura: &BTreeMap<String, Seguindo>,
    pontos: &BTreeMap<String, i64>,
) -> Vec<Value> {
    if !normalize_config(config)["enabled"].as_bool().unwrap_or(false) {
        return Vec::new();
    }
    let mut reserva = Capacity::nova(config);
    let mut vistos: Vec<String> = Vec::new();
    for live in ativos {
        reserva.reserve(plataforma_de(live));
        vistos.push(key(live));
    }
    // Ordena cada plataforma e junta; a capacidade é por plataforma, então a ordem entre elas só
    // decide no teto antigo `max`, e aí o seguido deve ganhar.
    let mut juntas: Vec<Value> = Vec::new();
    for p in ["twitch", "kick"] {
        juntas.extend(ordenar(linhas, p, favoritos, leitura, pontos));
    }
    juntas.sort_by(|a, b| {
        let (ka, kb) = (key(a), key(b));
        let (sa, sb) = (seguido(&ka, favoritos, leitura), seguido(&kb, favoritos, leitura));
        if sa != sb {
            return sb.cmp(&sa);
        }
        if sa {
            match (pontos.get(&ka).copied(), pontos.get(&kb).copied()) {
                (Some(x), Some(y)) if x != y => return y.cmp(&x),
                (Some(_), None) => return std::cmp::Ordering::Less,
                (None, Some(_)) => return std::cmp::Ordering::Greater,
                _ => {}
            }
        }
        vistas(b).partial_cmp(&vistas(a)).unwrap_or(std::cmp::Ordering::Equal)
    });
    let mut escolhidas = Vec::new();
    for row in juntas {
        let p = plataforma_de(&row).to_string();
        let nome = channel(&p, &row["channel"]);
        if nome.is_empty() {
            continue;
        }
        let live = json!({ "platform": p, "channel": nome });
        let chave = key(&live);
        if vistos.contains(&chave) || !reserva.reserve(&p) {
            continue;
        }
        vistos.push(chave);
        escolhidas.push(live);
    }
    escolhidas
}

fn com_vistas(linha: &Value, vistas: f64) -> Value {
    json!({ "platform": plataforma_de(linha), "channel": nome_do_serial(linha), "viewers": vistas })
}

/// O melhor canal livre de uma plataforma, respeitando `ativos` e `excluir`.
pub fn melhor_livre(
    linhas: &[Value],
    plataforma: &str,
    ativos: &BTreeSet<String>,
    excluir: &BTreeSet<String>,
    favoritos: &BTreeSet<String>,
    leitura: &BTreeMap<String, Seguindo>,
    pontos: &BTreeMap<String, i64>,
) -> Option<Value> {
    ordenar(linhas, plataforma, favoritos, leitura, pontos).into_iter().find(|l| {
        let chave = key(l);
        !ativos.contains(&chave) && !excluir.contains(&chave) && !channel(plataforma, &l["channel"]).is_empty()
    }).map(|l| com_vistas(&l, vistas(&l)))
}

/// O melhor canal livre que a pessoa segue (favorito ou leitura "seguindo").
pub fn melhor_seguido_livre(
    linhas: &[Value],
    plataforma: &str,
    ativos: &BTreeSet<String>,
    excluir: &BTreeSet<String>,
    favoritos: &BTreeSet<String>,
    leitura: &BTreeMap<String, Seguindo>,
    pontos: &BTreeMap<String, i64>,
) -> Option<Value> {
    ordenar(linhas, plataforma, favoritos, leitura, pontos).into_iter().find(|l| {
        let chave = key(l);
        seguido(&chave, favoritos, leitura)
            && !ativos.contains(&chave)
            && !excluir.contains(&chave)
            && !channel(plataforma, &l["channel"]).is_empty()
    }).map(|l| com_vistas(&l, vistas(&l)))
}

/// Entre as lives abertas de uma plataforma, a pior que a página confirmou que NÃO é seguida
/// (`Seguindo::Nao`) e que não é favorita (menos vistas; empate pela ordem da lista). É ela que
/// cede lugar quando uma seguida entra no ar. Desconhecido ou favorito nunca cede por prioridade.
pub fn pior_nao_seguido(
    ativos: &[Value],
    plataforma: &str,
    favoritos: &BTreeSet<String>,
    leitura: &BTreeMap<String, Seguindo>,
) -> Option<Value> {
    let mut piores: Vec<&Value> = ativos
        .iter()
        .filter(|l| {
            let chave = key(l);
            plataforma_de(l) == plataforma
                && !favoritos.contains(&chave)
                && leitura.get(&chave) == Some(&Seguindo::Nao)
        })
        .collect();
    // Menor audiência primeiro; `min_by` devolve o primeiro em empate, então percorre ao contrário
    // para manter a ordem estável e escolher o último empatado? Para a escolha tanto faz: o mesmo
    // canal não pode ceder duas vezes no mesmo minuto por causa do limite de troca.
    piores.sort_by(|a, b| vistas(a).partial_cmp(&vistas(b)).unwrap_or(std::cmp::Ordering::Equal));
    piores.first().map(|l| (*l).clone())
}

/// A ordem preferida entre duas listas auxiliares (para os testes e para o estado).
pub fn ordem_das_chaves(linhas: &[Value], favoritos: &BTreeSet<String>, leitura: &BTreeMap<String, Seguindo>, pontos: &BTreeMap<String, i64>) -> Vec<String> {
    let mut todas = Vec::new();
    for p in ["twitch", "kick"] {
        todas.extend(ordenar(linhas, p, favoritos, leitura, pontos).iter().map(key));
    }
    todas
}

#[cfg(test)]
mod testes {
    use super::*;

    fn linha(p: &str, c: &str, v: i64) -> Value {
        json!({ "platform": p, "channel": c, "viewers": v })
    }

    fn config(max_twitch: i64, max_kick: i64) -> Value {
        json!({ "acceptedRisk": true, "enabled": true, "maxTwitch": max_twitch, "maxKick": max_kick,
            "quality160": false, "saveData": false, "hideChat": false, "memoryGuard": false,
            "autoBau": false, "mostrarPontos": false, "dailyKick": false })
    }

    #[test]
    fn seguidas_primeiro_pelo_saldo_conhecido_e_depois_por_audiência() {
        let (fav, mut leitura, mut pontos) = (BTreeSet::new(), BTreeMap::new(), BTreeMap::new());
        let linhas = [linha("twitch", "grande", 1000), linha("twitch", "seguida_a", 10), linha("twitch", "seguida_b", 5), linha("twitch", "meia", 500)];
        let mut fav = fav;
        fav.insert("twitch:seguida_a".into());
        fav.insert("twitch:seguida_b".into());
        // Sem saldo conhecido, entre as seguidas decide a audiência; as não seguidas vêm depois.
        let ordem: Vec<String> = ordenar(&linhas, "twitch", &fav, &leitura, &pontos).iter().map(key).collect();
        assert_eq!(ordem, ["twitch:seguida_a", "twitch:seguida_b", "twitch:grande", "twitch:meia"]);
        // O saldo é por canal: a seguida com mais pontos conhecidos passa na frente.
        pontos.insert("twitch:seguida_a".into(), 10);
        pontos.insert("twitch:seguida_b".into(), 900);
        let ordem: Vec<String> = ordenar(&linhas, "twitch", &fav, &leitura, &pontos).iter().map(key).collect();
        assert_eq!(ordem, ["twitch:seguida_b", "twitch:seguida_a", "twitch:grande", "twitch:meia"]);
        // Sem nenhuma seguida no ar, as demais por audiência.
        leitura.insert("twitch:meia".into(), Seguindo::Nao);
        let vazio = BTreeSet::new();
        let ordem: Vec<String> = ordenar(&linhas, "twitch", &vazio, &leitura, &pontos).iter().map(key).collect();
        assert_eq!(ordem, ["twitch:grande", "twitch:meia", "twitch:seguida_a", "twitch:seguida_b"]);
    }

    #[test]
    fn leitura_da_pagina_conta_como_seguida_so_quando_diz_sim() {
        let fav = BTreeSet::new();
        let mut leitura = BTreeMap::new();
        leitura.insert("twitch:a".into(), Seguindo::Sim);
        leitura.insert("twitch:b".into(), Seguindo::Desconhecido);
        leitura.insert("twitch:c".into(), Seguindo::Nao);
        assert!(seguido("twitch:a", &fav, &leitura));
        assert!(!seguido("twitch:b", &fav, &leitura), "desconhecido não é seguida");
        assert!(!seguido("twitch:c", &fav, &leitura), "não segue de verdade continua não seguido");
        assert!(!seguido("twitch:d", &fav, &leitura));
        // Favorito manual vence qualquer leitura, inclusive "não segue" e "desconhecido".
        let mut fav = BTreeSet::new();
        fav.insert("twitch:b".into());
        fav.insert("twitch:c".into());
        assert!(seguido("twitch:b", &fav, &leitura));
        assert!(seguido("twitch:c", &fav, &leitura));
    }

    #[test]
    fn selecionar_respeita_vagas_e_prioriza_seguidas() {
        let linhas = [linha("twitch", "grande", 100), linha("twitch", "minha", 1), linha("kick", "kgrande", 90), linha("kick", "kminha", 2)];
        let mut fav = BTreeSet::new();
        fav.insert("twitch:minha".into());
        fav.insert("kick:kminha".into());
        let (leitura, pontos) = (BTreeMap::new(), BTreeMap::new());
        let cfg = config(1, 1);
        let escolha = selecionar(&cfg, &linhas, &[], &fav, &leitura, &pontos);
        assert_eq!(escolha, [json!({ "platform": "kick", "channel": "kminha" }), json!({ "platform": "twitch", "channel": "minha" })]);
        // Já aberta a seguida, sobra a vaga da outra plataforma.
        let ativos = [json!({ "platform": "twitch", "channel": "minha" })];
        let escolha = selecionar(&cfg, &linhas, &ativos, &fav, &leitura, &pontos);
        assert_eq!(escolha, [json!({ "platform": "kick", "channel": "kminha" })]);
        // Sem seguida, audiência; e limite 0 não abre nada daquela plataforma.
        let vazio = BTreeSet::new();
        let escolha = selecionar(&config(0, 1), &linhas, &[], &vazio, &leitura, &pontos);
        assert_eq!(escolha, [json!({ "platform": "kick", "channel": "kgrande" })]);
    }

    #[test]
    fn melhor_livre_exclui_abertas_e_recentes_e_pior_nao_seguido_escolhe_menos_vistas() {
        let linhas = [
            linha("twitch", "alfa", 10),
            linha("twitch", "bravo", 20),
            linha("twitch", "charlie", 30),
        ];
        let (leitura, pontos) = (BTreeMap::new(), BTreeMap::new());
        let mut fav = BTreeSet::new();
        fav.insert("twitch:charlie".into());
        let ativos: BTreeSet<String> = ["twitch:bravo".into()].into_iter().collect();
        let excluir: BTreeSet<String> = ["twitch:charlie".into()].into_iter().collect();
        let melhor = melhor_livre(&linhas, "twitch", &ativos, &excluir, &fav, &leitura, &pontos).unwrap();
        assert_eq!(key(&melhor), "twitch:alfa");
        // Sem excluir, a seguida ganha a vaga.
        let melhor = melhor_livre(&linhas, "twitch", &ativos, &BTreeSet::new(), &fav, &leitura, &pontos).unwrap();
        assert_eq!(key(&melhor), "twitch:charlie");
        let esta = [json!({ "platform": "twitch", "channel": "bravo", "viewers": 20 }), json!({ "platform": "twitch", "channel": "alfa", "viewers": 10 })];
        // Desconhecido (ou sem leitura) não é "não segue": ninguém cede lugar por prioridade.
        assert!(pior_nao_seguido(&esta, "twitch", &fav, &leitura).is_none());
        // Só cede quem a página confirmou como não segue e não é favorito.
        let mut leitura = leitura;
        leitura.insert("twitch:alfa".into(), Seguindo::Nao);
        let pior = pior_nao_seguido(&esta, "twitch", &fav, &leitura).unwrap();
        assert_eq!(key(&pior), "twitch:alfa");
        let mut favorita = fav.clone();
        favorita.insert("twitch:alfa".into());
        assert!(pior_nao_seguido(&esta, "twitch", &favorita, &leitura).is_none(), "favorito nunca cede");

        let saida = melhor_seguido_livre(&linhas, "twitch", &BTreeSet::new(), &BTreeSet::new(), &fav, &leitura, &pontos).unwrap();
        assert_eq!(key(&saida), "twitch:charlie");
        assert!(melhor_seguido_livre(&linhas, "twitch", &ativos, &BTreeSet::new(), &BTreeSet::new(), &leitura, &pontos).is_none());
    }
}
