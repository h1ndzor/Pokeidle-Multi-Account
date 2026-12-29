// O que a página de uma conta guardou, conferido pela CI do Windows (autoteste.rs). Só usa o serde_json, para ser testado
// também fora do Windows (crates/ponte/tests/autoteste_guardado.rs).
//
// As extensões de mentira da conferência contam, no localStorage da conta em que rodaram, as vezes em que rodaram (chave
// `rastro-<quem>`). Esse rastro fica na página do jogo e passa de uma abertura para a outra: é o histórico de onde cada
// extensão rodou. Por isso a conferência do isolamento exige, conta por conta, os dados dela e EXATAMENTE os rastros
// esperados ali: um rastro a mais (extensão onde não foi ligada) ou a menos (não rodou onde foi ligada) reprova.
use serde_json::Value;

/// Um rastro esperado: de quem, e quantas vezes rodou (`None` = pelo menos uma).
pub type Rastro = (&'static str, Option<u64>);

/// Na gravação, as conferências do isolamento rodam antes da parte da /hunt: nenhuma conta tem rastro.
pub const NA_GRAVACAO: [&[Rastro]; 4] = [&[], &[], &[], &[]];

/// Na segunda abertura, o que a gravação deixou (e a /hunt da conta 2, que volta nela):
/// - conta 1: nunca teve extensão;
/// - conta 2: a /hunt, ligada no fim da gravação e de novo nesta abertura;
/// - conta 3: a /hunt, ligada uma vez pela tela; e o Rotom Sniper antigo exatamente 2 vezes, as duas em que o próprio teste o
///   pôs no perfil dela por fora do app (sniper_antigo_no_perfil). Uma 3ª vez seria o app deixando-o rodar;
/// - conta 4: a /hunt, ligada e desligada várias vezes pela tela.
///
/// As extensões disfarçadas (o Sniper com o nome da /hunt) têm chaves próprias e não aparecem em conta nenhuma.
pub const NO_RELER: [&[Rastro]; 4] = [&[], &[("hunt", None)], &[("hunt", None), ("sniper", Some(2))], &[("hunt", None)]];

/// `r` é o que LER_GUARDADO devolve: `{ cookie, local: "chave,valor&chave,valor", banco }`.
pub fn so_o_dela(r: &Value, valor: &str, rastros: &[Rastro]) -> Result<String, String> {
  let falha = |porque: &str| Err(format!("esperava {valor} e rastros {rastros:?}; {porque}; veio {r}"));
  if r["cookie"] != format!("conta={valor}") || r["banco"] != valor {
    return falha("cookie ou banco de outra conta");
  }
  let local = r["local"].as_str().unwrap_or_default();
  let mut entradas: Vec<(&str, &str)> = Vec::new();
  for e in local.split('&').filter(|e| !e.is_empty()) {
    match e.split_once(',') {
      Some(par) if !entradas.iter().any(|(k, _)| *k == par.0) => entradas.push(par),
      _ => return falha("localStorage ilegível"),
    }
  }
  if !entradas.contains(&("conta", valor)) {
    return falha("localStorage sem o valor da conta");
  }
  for (chave, vezes) in &entradas {
    if *chave == "conta" {
      continue;
    }
    let quem = chave.strip_prefix("rastro-");
    let Some(&(_, esperado)) = rastros.iter().find(|(q, _)| Some(*q) == quem) else {
      return falha(&format!("{chave} não devia estar aqui"));
    };
    match vezes.parse::<u64>() {
      Ok(n) if n > 0 && esperado.is_none_or(|e| e == n) => {}
      _ => return falha(&format!("{chave} rodou {vezes} vez(es)")),
    }
  }
  if let Some((quem, _)) = rastros.iter().find(|(q, _)| !entradas.iter().any(|(k, _)| k.strip_prefix("rastro-") == Some(q))) {
    return falha(&format!("sem o rastro de {quem}"));
  }
  Ok(r.to_string())
}
