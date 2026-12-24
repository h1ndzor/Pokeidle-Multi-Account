//! Política pura de escolha da Torre. Porta de `src/torre-escolha.js`.
//!
//! O JS exporta `decidir` e `politicaPadrao`. `decidir` envolve `avaliar` num
//! `try/catch`: entradas ilegíveis (inclusive `null`, cujo destructuring lança)
//! viram `{ opcao: "padrao", motivo }` e nunca autorizam uma ação. Aqui
//! `decidir` recebe `serde_json::Value` e reproduz esse contrato; não há
//! relógio, sorteio, DOM nem E/S.

use serde_json::{json, Value};

const MAX_SAFE_INT: f64 = 9_007_199_254_740_991.0;

/// `politicaPadrao` do JS, congelada.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Politica {
    pub limiar_defesa_pct: f64,
    pub vivos_minimos_para_aoe: f64,
}

pub const POLITICA_PADRAO: Politica = Politica {
    limiar_defesa_pct: 35.0,
    vivos_minimos_para_aoe: 3.0,
};

const ENTRADA_ILEGIVEL: &str = "Entrada ilegível.";
const ANDAR_OU_EQUIPE: &str = "Andar ou equipe desconhecidos.";
const EQUIPE_INCOMPLETA: &str = "Equipe incompleta ou inconsistente.";
const POLITICA_INVALIDA: &str = "Política inválida.";
const AOE_DESCONHECIDO: &str = "Política ou estado do AoE desconhecido.";
const MOTIVO_DEFESA: &str = "Vida média abaixo do limite.";
const MOTIVO_DANO: &str = "Vida média no limite ou acima.";
const MOTIVO_REVIVER: &str = "Recuperar um integrante caído.";
const MOTIVO_AOE: &str = "Ampliar a cobertura de AoE.";
const MOTIVO_CURA: &str = "Toda a equipe já tem AoE.";

fn padrao(motivo: &str) -> Value {
    json!({ "opcao": "padrao", "motivo": motivo })
}

fn campo<'a>(v: &'a Value, chave: &str) -> Option<&'a Value> {
    v.as_object().and_then(|m| m.get(chave))
}

/// `Number.isFinite` estrito: só número JSON, sem coerção de texto/objetos.
fn numero(v: Option<&Value>) -> Option<f64> {
    match v {
        Some(Value::Number(n)) => n.as_f64().filter(|x| x.is_finite()),
        _ => None,
    }
}

/// `Number.isSafeInteger(x)`.
fn inteiro_seguro(x: f64) -> bool {
    x.is_finite() && x.fract() == 0.0 && x.abs() <= MAX_SAFE_INT
}

/// `idValido`: inteiro seguro e maior que zero.
fn id_valido(v: Option<&Value>) -> Option<f64> {
    numero(v).filter(|x| *x > 0.0 && inteiro_seguro(*x))
}

/// `p.id === principalId`: comparação estrita, então `principalId` precisa ser
/// número (texto, nulo, booleano, lista ou objeto nunca casam).
fn id_igual(principal_id: Option<&Value>, id: f64) -> bool {
    match principal_id {
        Some(Value::Number(n)) => n.as_f64().map(|x| x == id).unwrap_or(false),
        _ => false,
    }
}

/// `id` de um integrante já validado pelo laço de `avaliar`.
fn id_de(p: &Value) -> f64 {
    numero(campo(p, "id")).unwrap_or(0.0)
}

/// `escolherAlvo(candidatos, principalId)`: `candidatos` nunca é vazio e todos
/// os ids já foram validados. Compara `poder` e depois `nivel` apenas quando
/// todos os empatados têm a métrica conhecida e positiva; depois desempata
/// pelo principal e, por fim, pelo menor id (estável).
fn escolher_alvo(candidatos: &[&Value], principal_id: Option<&Value>) -> f64 {
    let mut atuais: Vec<&Value> = candidatos.to_vec();
    for chave in ["poder", "nivel"] {
        if atuais.len() == 1 {
            break;
        }
        let metrica = |p: &Value| numero(campo(p, chave)).filter(|x| *x > 0.0);
        if atuais.iter().any(|p| metrica(p).is_none()) {
            continue;
        }
        let maior = atuais
            .iter()
            .filter_map(|p| metrica(p))
            .fold(0.0_f64, f64::max);
        atuais.retain(|p| metrica(p) == Some(maior));
    }
    if atuais.len() == 1 {
        return id_de(atuais[0]);
    }
    if let Some(escolhido) = atuais.iter().find(|p| id_igual(principal_id, id_de(p))) {
        return id_de(escolhido);
    }
    atuais
        .iter()
        .map(|p| id_de(p))
        .fold(f64::INFINITY, f64::min)
}

fn avaliar(dados: &Value) -> Value {
    let tipo_andar = campo(dados, "tipoAndar").and_then(Value::as_str);
    let equipe = match campo(dados, "equipe").and_then(Value::as_array) {
        Some(lista) if !lista.is_empty() => lista,
        _ => return padrao(ANDAR_OU_EQUIPE),
    };
    if !matches!(tipo_andar, Some("chefe" | "comum")) {
        return padrao(ANDAR_OU_EQUIPE);
    }

    let mut ids: Vec<f64> = Vec::with_capacity(equipe.len());
    for p in equipe {
        let Some(id) = id_valido(campo(p, "id")) else {
            return padrao(EQUIPE_INCOMPLETA);
        };
        if ids.contains(&id) {
            return padrao(EQUIPE_INCOMPLETA);
        }
        let (Some(hp), Some(hp_max)) = (numero(campo(p, "hp")), numero(campo(p, "hpMax"))) else {
            return padrao(EQUIPE_INCOMPLETA);
        };
        if hp_max <= 0.0 || hp < 0.0 || hp > hp_max {
            return padrao(EQUIPE_INCOMPLETA);
        }
        let caido_ok = matches!(
            campo(p, "caido"),
            Some(Value::Bool(caido)) if *caido == (hp == 0.0)
        );
        if !caido_ok {
            return padrao(EQUIPE_INCOMPLETA);
        }
        ids.push(id);
    }

    // `politica = politicaPadrao` só vale quando a chave está ausente
    // (`undefined` no JS); `null` explícito é valor inválido.
    let politica = campo(dados, "politica");
    let limiar = match politica {
        None => POLITICA_PADRAO.limiar_defesa_pct,
        Some(pol) => {
            let Some(x) = numero(campo(pol, "limiarDefesaPct")) else {
                return padrao(POLITICA_INVALIDA);
            };
            if x < 0.0 || x > 100.0 {
                return padrao(POLITICA_INVALIDA);
            }
            x
        }
    };

    if tipo_andar == Some("comum") {
        let mut soma = 0.0_f64;
        for p in equipe {
            let hp = numero(campo(p, "hp")).unwrap_or(0.0);
            let hp_max = numero(campo(p, "hpMax")).unwrap_or(1.0);
            soma += 100.0 * (hp / hp_max);
        }
        let media = soma / equipe.len() as f64;
        return if media < limiar {
            json!({ "opcao": "defesa", "motivo": MOTIVO_DEFESA })
        } else {
            json!({ "opcao": "dano", "motivo": MOTIVO_DANO })
        };
    }

    let minimo = match politica {
        None => POLITICA_PADRAO.vivos_minimos_para_aoe,
        Some(pol) => match numero(campo(pol, "vivosMinimosParaAoE")) {
            Some(x) if inteiro_seguro(x) && x >= 1.0 => x,
            _ => return padrao(AOE_DESCONHECIDO),
        },
    };
    if !equipe
        .iter()
        .all(|p| matches!(campo(p, "temAoE"), Some(Value::Bool(_))))
    {
        return padrao(AOE_DESCONHECIDO);
    }

    let principal_id = campo(dados, "principalId");
    let mut vivos: Vec<&Value> = Vec::new();
    let mut caidos: Vec<&Value> = Vec::new();
    let mut candidatos: Vec<&Value> = Vec::new();
    for p in equipe {
        let caido = matches!(campo(p, "caido"), Some(Value::Bool(true)));
        if caido {
            caidos.push(p);
        } else {
            vivos.push(p);
            if matches!(campo(p, "temAoE"), Some(Value::Bool(false))) {
                candidatos.push(p);
            }
        }
    }

    if !caidos.is_empty() && ((vivos.len() as f64) < minimo || candidatos.is_empty()) {
        let id = escolher_alvo(&caidos, principal_id);
        return json!({
            "opcao": "reviver",
            "alvoId": id as u64,
            "motivo": MOTIVO_REVIVER
        });
    }
    if !candidatos.is_empty() {
        let id = escolher_alvo(&candidatos, principal_id);
        return json!({
            "opcao": "aoe",
            "alvoId": id as u64,
            "motivo": MOTIVO_AOE
        });
    }
    json!({ "opcao": "cura", "motivo": MOTIVO_CURA })
}

/// `decidir(dados)`: nunca autoriza ação em entrada ilegível. Equivale ao
/// `try { return avaliar(dados) } catch { return padrao('Entrada ilegível.') }`
/// do JS; `null` é o caso que lança no destructuring do parâmetro.
pub fn decidir(dados: &Value) -> Value {
    if dados.is_null() {
        return padrao(ENTRADA_ILEGIVEL);
    }
    avaliar(dados)
}
