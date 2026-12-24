//! Porta de src/rare-tracker.js: contadores por conta (shiny, lendário, abates).
//! A parte de disco (open com statSync/writeFileSync/rename) não é portada; a entrada do
//! arquivo (tamanho + conteúdo) entra por parâmetro em \`abrir\`, e a gravação sai como
//! texto pronto em flush_json/reset.
use crate::jsval;
use serde_json::Value;

pub const MAX: i64 = 2_251_799_813_685_247; // Math.floor(Number.MAX_SAFE_INTEGER / 4)

/// empty(): 4 contas com [0, 0, 0].
pub fn empty() -> Vec<[i64; 3]> {
    vec![[0, 0, 0]; 4]
}

/// valid(rows): 4 linhas de 3 inteiros seguros entre 0 e MAX.
pub fn valid(rows: &Value) -> bool {
    let Some(lista) = rows.as_array() else { return false };
    if lista.len() != 4 {
        return false;
    }
    lista.iter().all(|row| {
        let Some(linha) = row.as_array() else { return false };
        linha.len() == 3
            && linha
                .iter()
                .all(|n| jsval::safe_integer(n) && jsval::as_f64(n).is_some_and(|f| f >= 0.0 && f <= MAX as f64))
    })
}

/// add(rows, id, key): soma 1 no lugar, com teto em MAX; fora dos limites não faz nada.
pub fn add(rows: &mut Vec<[i64; 3]>, id: i64, key: i64) {
    if !(0..4).contains(&id) || !(0..3).contains(&key) {
        return;
    }
    rows[id as usize][key as usize] = (rows[id as usize][key as usize] + 1).min(MAX);
}

/// Número no formato toLocaleString('pt-BR'): grupos de 3 com ponto; frações até 3 casas
/// com vírgula, arredondamento halfExpand (como o Intl do JS). Sem negativos nestes contadores.
pub fn numero_ptbr(valor: f64) -> String {
    let inteiro = valor.trunc().abs() as i64;
    let mut inteiro_texto = inteiro.to_string();
    let mut grupos: Vec<String> = Vec::new();
    while inteiro_texto.len() > 3 {
        let corte = inteiro_texto.len() - 3;
        grupos.push(inteiro_texto[corte..].to_string());
        inteiro_texto = inteiro_texto[..corte].to_string();
    }
    grupos.push(inteiro_texto);
    let texto = grupos.iter().rev().map(String::as_str).collect::<Vec<_>>().join(".");
    let frac = valor - valor.trunc();
    if frac == 0.0 {
        return texto;
    }
    // Fração: expansão decimal exata do double, arredondada a 3 casas (halfExpand:
    // a 4ª casa decide; meio exato vai para cima).
    let expandida = format!("{:.80}", frac.abs());
    let casas: Vec<char> = expandida.chars().skip(2).collect();
    let mut algarismos: String = casas.iter().take(3).collect();
    let quarta = casas.get(3).copied().unwrap_or('0');
    let mut sobre_inteiro = false;
    if quarta >= '5' {
        let mut digitos: Vec<u8> = algarismos.bytes().map(|b| b - b'0').collect();
        let mut i = digitos.len();
        loop {
            if i == 0 {
                sobre_inteiro = true;
                break;
            }
            i -= 1;
            digitos[i] += 1;
            if digitos[i] == 10 {
                digitos[i] = 0;
            } else {
                break;
            }
        }
        algarismos = digitos.iter().map(|d| (d + b'0') as char).collect();
    }
    let mut texto = texto;
    if sobre_inteiro {
        // Fração virou 1: soma no inteiro e refaz os grupos (caso 0,9995…).
        return numero_ptbr(valor.trunc().abs() + 1.0);
    }
    while algarismos.ends_with('0') {
        algarismos.pop();
    }
    if algarismos.is_empty() {
        return texto;
    }
    texto.push(',');
    texto.push_str(&algarismos);
    texto
}

/// describe([shiny, legendary, kills]): a linha de texto de uma conta.
pub fn describe(linha: &[i64; 3]) -> String {
    let shiny = linha[0] as f64;
    let legendary = linha[1] as f64;
    let kills = linha[2] as f64;
    let mut texto = format!(
        "{} shinies · {} lendários · {} abates",
        numero_ptbr(shiny),
        numero_ptbr(legendary),
        numero_ptbr(kills)
    );
    if shiny != 0.0 && kills != 0.0 {
        texto += &format!(
            " · 1 shiny capturado a cada {} abates",
            numero_ptbr(kills / shiny)
        );
    }
    texto
}

/// summary(rows): as 4 contas + o total.
pub fn summary(rows: &[[i64; 3]]) -> Vec<String> {
    let mut total = [0i64; 3];
    for r in rows {
        for i in 0..3 {
            total[i] += r[i];
        }
    }
    let mut todas: Vec<[i64; 3]> = rows.to_vec();
    todas.push(total);
    todas.iter().map(describe).collect()
}

/// Estado do leitor de arquivo (o open do JS, sem a parte de disco).
pub struct Leitor {
    rows: Vec<[i64; 3]>,
    dirty: bool,
    blocked: bool,
}

/// Entrada do arquivo: ausente (ENOENT) ou tamanho + conteúdo decodificado.
pub enum Arquivo {
    Ausente,
    Conteudo { tamanho: u64, conteudo: Option<String> },
}

impl Leitor {
    /// open(file, fs) sem o fs: o que importa é o tamanho e o conteúdo lido.
    pub fn abrir(arquivo: Arquivo) -> Self {
        let mut leitor = Leitor { rows: empty(), dirty: false, blocked: false };
        match arquivo {
            Arquivo::Ausente => { /* ENOENT: começa vazio, sem bloqueio */ }
            Arquivo::Conteudo { tamanho, conteudo } => {
                let mut erro = tamanho > 1024;
                if !erro {
                    let parsed = (|| -> Result<Value, ()> {
                        let conteudo = conteudo.ok_or(())?;
                        let data: Value = serde_json::from_str(&conteudo).map_err(|_| ())?;
                        if !valid(&data) {
                            return Err(());
                        }
                        Ok(data)
                    })();
                    match parsed {
                        Ok(data) => {
                            leitor.rows = data
                                .as_array()
                                .unwrap()
                                .iter()
                                .map(|row| {
                                    let mut linha = [0i64; 3];
                                    for (i, n) in row.as_array().unwrap().iter().enumerate() {
                                        linha[i] = jsval::as_f64(n).unwrap() as i64;
                                    }
                                    linha
                                })
                                .collect();
                        }
                        Err(()) => erro = true,
                    }
                }
                if erro {
                    leitor.blocked = true; // e.code !== 'ENOENT' no JS: qualquer outro erro bloqueia.
                }
            }
        }
        leitor
    }

    /// record(id, key): soma no contador; arquivo bloqueado não conta.
    pub fn record(&mut self, id: i64, key: i64) {
        if !self.blocked {
            add(&mut self.rows, id, key);
            self.dirty = true;
        }
    }

    /// flush(): devolve o JSON a gravar quando há algo novo (a gravação em si é E/S).
    pub fn flush_json(&mut self) -> Option<String> {
        if self.dirty {
            self.dirty = false;
            Some(serde_json::to_string(&Value::Array(
                self.rows.iter().map(|r| serde_json::json!([r[0], r[1], r[2]])).collect(),
            )).unwrap())
        } else {
            None
        }
    }

    /// reset(): zera, grava e destrava (mesmo quando bloqueado, como no JS).
    pub fn reset(&mut self) -> String {
        let proximo = empty();
        let json = serde_json::to_string(&Value::Array(
            proximo.iter().map(|r| serde_json::json!([r[0], r[1], r[2]])).collect(),
        )).unwrap();
        self.rows = proximo;
        self.dirty = false;
        self.blocked = false;
        json
    }

    /// lines(): as 5 linhas de texto (ou a mensagem de bloqueio).
    pub fn lines(&self) -> Vec<String> {
        if self.blocked {
            vec!["Arquivo inválido ou inacessível. Corrija o acesso ou zere os contadores para recomeçar.".into()]
        } else {
            summary(&self.rows)
        }
    }
}
