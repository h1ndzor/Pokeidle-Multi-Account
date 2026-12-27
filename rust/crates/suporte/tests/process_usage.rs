mod comum;
use comum::*;
use registro::js::Js;
use suporte::process_usage::{memory_mb, summarize, Metrica};

fn fixture() -> Js {
    Js::parse(include_str!("fixtures/process_usage.json")).unwrap()
}

#[test]
fn soma_sem_total_parcial() {
    for c in casos(&fixture(), "usos") {
        let itens: Vec<Metrica> = c.get("itens").unwrap().as_arr().unwrap().iter().map(metrica).collect();
        let windows = txt(c, "plataforma") == "win32";
        let privado = |m: &Metrica| c.get("privado").unwrap().get(&m.pid.to_string()).and_then(Js::as_num);
        let (cpu, memoria) = summarize(&itens, windows, &privado);
        assert_eq!(&Js::obj([("cpu", cpu.into()), ("memory", opcional(memoria))]), c.get("sai").unwrap(), "{c:?}");
        let cada = itens.iter().map(|m| opcional(memory_mb(m, windows, &privado))).collect();
        assert_eq!(&Js::Arr(cada), c.get("cada").unwrap());
    }
}
