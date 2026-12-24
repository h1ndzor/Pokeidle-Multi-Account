'use strict';
/*
 * PokeIdle Multi · celular (PWA somente leitura) — contrato v1.
 * Sem frameworks, sem CDN, sem service worker, sem armazenamento local.
 * Toda string vinda do snapshot passa por listas permitidas; nada é
 * inserido como HTML (createElement/textContent/setAttribute apenas).
 */
(function (raiz, fabrica) {
  const api = fabrica();
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  else raiz.MobileApp = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const NS_SVG = 'http://www.w3.org/2000/svg';
  const LIMITE_MS = 15000;
  const INTERVALO_MS = 10000;
  const INTERVALO_APROVACAO_SEGUNDOS = 6;

  function mapa(objeto) {
    const m = Object.create(null);
    for (const chave of Object.keys(objeto)) m[chave] = objeto[chave];
    return Object.freeze(m);
  }
  function deMapa(lista, chave) {
    return typeof chave === 'string' && Object.prototype.hasOwnProperty.call(lista, chave) ? lista[chave] : null;
  }
  function inteiro(valor) {
    return typeof valor === 'number' && Number.isSafeInteger(valor) && valor >= 0;
  }

  const PRESENCA = mapa({
    online: { rotulo: 'Online', icone: 'online' },
    offline: { rotulo: 'Offline', icone: 'offline' },
    inactive: { rotulo: 'Inativa', icone: 'inativa' },
    unknown: { rotulo: 'Desconhecida', icone: 'desconhecida' }
  });
  const LOCAL = mapa({
    hunt: 'Hunt',
    centro: 'Centro',
    casa: 'Casa',
    arena: 'Arena',
    torre: 'Torre',
    mistico: 'Místico',
    safari: 'Safari',
    outro: 'Outro'
  });
  const VOTO = mapa({ pendente: 'Pendente', feito: 'Feito' });
  const PASSE = mapa({ pendente: 'Pendente', feito: 'Feito', fora: 'Fora' });
  const TORRE = mapa({
    andamento: 'Em andamento',
    feita: 'Feita',
    livre: 'Livre',
    'sem-tokens': 'Sem tokens',
    fechada: 'Fechada'
  });
  const TIPO_EVENTO = mapa({
    shiny: { rotulo: 'Shiny', icone: 'shiny' },
    drop: { rotulo: 'Drop', icone: 'drop' },
    quedas: { rotulo: 'Quedas', icone: 'quedas' },
    estoque: { rotulo: 'Estoque', icone: 'estoque' }
  });
  const AVISO_ESTOQUE = mapa({ baixo: 'Baixo', zerado: 'Zerado', desligado: 'Desligado' });
  const GRUPO_ESTOQUE = [
    ['bolas', 'Bolas'],
    ['pocoes', 'Poções'],
    ['revives', 'Revives']
  ];
  const PROBLEMA = mapa({ alert: 'Alerta', stuck: 'Travada', semAbates: 'Sem abates' });
  const DROPS = [
    ['bossTokens', 'Tokens de chefe'],
    ['fragChave', 'Fragmentos de chave'],
    ['fragShiny', 'Fragmentos de shiny'],
    ['fragBicicleta', 'Fragmentos de bicicleta'],
    ['ossoSacrificio', 'Ossos de sacrifício'],
    ['fragMega', 'Fragmentos de Mega'],
    ['fragMegaShiny', 'Fragmentos de Mega shiny'],
    ['tmPeca', 'TMs'],
    ['tmPecaAoe', 'TMs em área'],
    ['ticketMistico', 'Tickets míticos'],
    ['ticketSafari', 'Tickets de safari'],
    ['fragOvoShiny', 'Fragmentos de ovo shiny']
  ];
  // Nomes canônicos locais (mesma lista de src/mobile-species.json, embutida
  // para que a tela só exiba espécies da lista permitida).
  const ESPECIES = (function () {
    const lista = Object.create(null);
    const nomes = ["Bulbasaur","Ivysaur","Venusaur","Charmander","Charmeleon","Charizard","Squirtle","Wartortle","Blastoise","Caterpie","Metapod","Butterfree","Weedle","Kakuna","Beedrill","Pidgey","Pidgeotto","Pidgeot","Rattata","Raticate","Spearow","Fearow","Ekans","Arbok","Pikachu","Raichu","Sandshrew","Sandslash","Nidoran♀","Nidorina","Nidoqueen","Nidoran♂","Nidorino","Nidoking","Clefairy","Clefable","Vulpix","Ninetales","Jigglypuff","Wigglytuff","Zubat","Golbat","Oddish","Gloom","Vileplume","Paras","Parasect","Venonat","Venomoth","Diglett","Dugtrio","Meowth","Persian","Psyduck","Golduck","Mankey","Primeape","Growlithe","Arcanine","Poliwag","Poliwhirl","Poliwrath","Abra","Kadabra","Alakazam","Machop","Machoke","Machamp","Bellsprout","Weepinbell","Victreebel","Tentacool","Tentacruel","Geodude","Graveler","Golem","Ponyta","Rapidash","Slowpoke","Slowbro","Magnemite","Magneton","Farfetch'd","Doduo","Dodrio","Seel","Dewgong","Grimer","Muk","Shellder","Cloyster","Gastly","Haunter","Gengar","Onix","Drowzee","Hypno","Krabby","Kingler","Voltorb","Electrode","Exeggcute","Exeggutor","Cubone","Marowak","Hitmonlee","Hitmonchan","Lickitung","Koffing","Weezing","Rhyhorn","Rhydon","Chansey","Tangela","Kangaskhan","Horsea","Seadra","Goldeen","Seaking","Staryu","Starmie","Mr. Mime","Scyther","Jynx","Electabuzz","Magmar","Pinsir","Tauros","Magikarp","Gyarados","Lapras","Ditto","Eevee","Vaporeon","Jolteon","Flareon","Porygon","Omanyte","Omastar","Kabuto","Kabutops","Aerodactyl","Snorlax","Articuno","Zapdos","Moltres","Dratini","Dragonair","Dragonite","Mewtwo","Mew","Chikorita","Bayleef","Meganium","Cyndaquil","Quilava","Typhlosion","Totodile","Croconaw","Feraligatr","Sentret","Furret","Hoothoot","Noctowl","Ledyba","Ledian","Spinarak","Ariados","Crobat","Chinchou","Lanturn","Pichu","Cleffa","Igglybuff","Togepi","Togetic","Natu","Xatu","Mareep","Flaaffy","Ampharos","Bellossom","Marill","Azumarill","Sudowoodo","Politoed","Hoppip","Skiploom","Jumpluff","Aipom","Sunkern","Sunflora","Yanma","Wooper","Quagsire","Espeon","Umbreon","Murkrow","Slowking","Misdreavus","Unown","Wobbuffet","Girafarig","Pineco","Forretress","Dunsparce","Gligar","Steelix","Snubbull","Granbull","Qwilfish","Scizor","Shuckle","Heracross","Sneasel","Teddiursa","Ursaring","Slugma","Magcargo","Swinub","Piloswine","Corsola","Remoraid","Octillery","Delibird","Mantine","Skarmory","Houndour","Houndoom","Kingdra","Phanpy","Donphan","Porygon2","Stantler","Smeargle","Tyrogue","Hitmontop","Smoochum","Elekid","Magby","Miltank","Blissey","Raikou","Entei","Suicune","Larvitar","Pupitar","Tyranitar","Lugia","Ho-Oh","Celebi","Treecko","Grovyle","Sceptile","Torchic","Combusken","Blaziken","Mudkip","Marshtomp","Swampert","Poochyena","Mightyena","Zigzagoon","Linoone","Wurmple","Silcoon","Beautifly","Cascoon","Dustox","Lotad","Lombre","Ludicolo","Seedot","Nuzleaf","Shiftry","Taillow","Swellow","Wingull","Pelipper","Ralts","Kirlia","Gardevoir","Surskit","Masquerain","Shroomish","Breloom","Slakoth","Vigoroth","Slaking","Nincada","Ninjask","Shedinja","Whismur","Loudred","Exploud","Makuhita","Hariyama","Azurill","Nosepass","Skitty","Delcatty","Sableye","Mawile","Aron","Lairon","Aggron","Meditite","Medicham","Electrike","Manectric","Plusle","Minun","Volbeat","Illumise","Roselia","Gulpin","Swalot","Carvanha","Sharpedo","Wailmer","Wailord","Numel","Camerupt","Torkoal","Spoink","Grumpig","Spinda","Trapinch","Vibrava","Flygon","Cacnea","Cacturne","Swablu","Altaria","Zangoose","Seviper","Lunatone","Solrock","Barboach","Whiscash","Corphish","Crawdaunt","Baltoy","Claydol","Lileep","Cradily","Anorith","Armaldo","Feebas","Milotic","Castform","Kecleon","Shuppet","Banette","Duskull","Dusclops","Tropius","Chimecho","Absol","Wynaut","Snorunt","Glalie","Spheal","Sealeo","Walrein","Clamperl","Huntail","Gorebyss","Relicanth","Luvdisc","Bagon","Shelgon","Salamence","Beldum","Metang","Metagross","Regirock","Regice","Registeel","Latias","Latios","Kyogre","Groudon","Rayquaza","Jirachi","Deoxys","Turtwig","Grotle","Torterra","Chimchar","Monferno","Infernape","Piplup","Prinplup","Empoleon","Starly","Staravia","Staraptor","Bidoof","Bibarel","Kricketot","Kricketune","Shinx","Luxio","Luxray","Budew","Roserade","Cranidos","Rampardos","Shieldon","Bastiodon","Burmy","Wormadam","Mothim","Combee","Vespiquen","Pachirisu","Buizel","Floatzel","Cherubi","Cherrim","Shellos","Gastrodon","Ambipom","Drifloon","Drifblim","Buneary","Lopunny","Mismagius","Honchkrow","Glameow","Purugly","Chingling","Stunky","Skuntank","Bronzor","Bronzong","Bonsly","Mime Jr.","Happiny","Chatot","Spiritomb","Gible","Gabite","Garchomp","Munchlax","Riolu","Lucario","Hippopotas","Hippowdon","Skorupi","Drapion","Croagunk","Toxicroak","Carnivine","Finneon","Lumineon","Mantyke","Snover","Abomasnow","Weavile","Magnezone","Lickilicky","Rhyperior","Tangrowth","Electivire","Magmortar","Togekiss","Yanmega","Leafeon","Glaceon","Gliscor","Mamoswine","Porygon-Z","Gallade","Probopass","Dusknoir","Froslass","Rotom","Uxie","Mesprit","Azelf","Dialga","Palkia","Heatran","Regigigas","Giratina","Cresselia","Phione","Manaphy","Darkrai","Shaymin","Arceus","Victini","Snivy","Servine","Serperior","Tepig","Pignite","Emboar","Oshawott","Dewott","Samurott","Patrat","Watchog","Lillipup","Herdier","Stoutland","Purrloin","Liepard","Pansage","Simisage","Pansear","Simisear","Panpour","Simipour","Munna","Musharna","Pidove","Tranquill","Unfezant","Blitzle","Zebstrika","Roggenrola","Boldore","Gigalith","Woobat","Swoobat","Drilbur","Excadrill","Audino","Timburr","Gurdurr","Conkeldurr","Tympole","Palpitoad","Seismitoad","Throh","Sawk","Sewaddle","Swadloon","Leavanny","Venipede","Whirlipede","Scolipede","Cottonee","Whimsicott","Petilil","Lilligant","Basculin","Sandile","Krokorok","Krookodile","Darumaka","Darmanitan","Maractus","Dwebble","Crustle","Scraggy","Scrafty","Sigilyph","Yamask","Cofagrigus","Tirtouga","Carracosta","Archen","Archeops","Trubbish","Garbodor","Zorua","Zoroark","Minccino","Cinccino","Gothita","Gothorita","Gothitelle","Solosis","Duosion","Reuniclus","Ducklett","Swanna","Vanillite","Vanillish","Vanilluxe","Deerling","Sawsbuck","Emolga","Karrablast","Escavalier","Foongus","Amoonguss","Frillish","Jellicent","Alomomola","Joltik","Galvantula","Ferroseed","Ferrothorn","Klink","Klang","Klinklang","Tynamo","Eelektrik","Eelektross","Elgyem","Beheeyem","Litwick","Lampent","Chandelure","Axew","Fraxure","Haxorus","Cubchoo","Beartic","Cryogonal","Shelmet","Accelgor","Stunfisk","Mienfoo","Mienshao","Druddigon","Golett","Golurk","Pawniard","Bisharp","Bouffalant","Rufflet","Braviary","Vullaby","Mandibuzz","Heatmor","Durant","Deino","Zweilous","Hydreigon","Larvesta","Volcarona","Cobalion","Terrakion","Virizion","Tornadus","Thundurus","Reshiram","Zekrom","Landorus","Kyurem","Keldeo","Meloetta","Genesect","Chespin","Quilladin","Chesnaught","Fennekin","Braixen","Delphox","Froakie","Frogadier","Greninja","Bunnelby","Diggersby","Fletchling","Fletchinder","Talonflame","Scatterbug","Spewpa","Vivillon","Litleo","Pyroar","Flabébé","Floette","Florges","Skiddo","Gogoat","Pancham","Pangoro","Furfrou","Espurr","Meowstic","Honedge","Doublade","Aegislash","Spritzee","Aromatisse","Swirlix","Slurpuff","Inkay","Malamar","Binacle","Barbaracle","Skrelp","Dragalge","Clauncher","Clawitzer","Helioptile","Heliolisk","Tyrunt","Tyrantrum","Amaura","Aurorus","Sylveon","Hawlucha","Dedenne","Carbink","Goomy","Sliggoo","Goodra","Klefki","Phantump","Trevenant","Pumpkaboo","Gourgeist","Bergmite","Avalugg","Noibat","Noivern","Xerneas","Yveltal","Zygarde","Diancie","Hoopa","Volcanion","Rowlet","Dartrix","Decidueye","Litten","Torracat","Incineroar","Popplio","Brionne","Primarina","Pikipek","Trumbeak","Toucannon","Yungoos","Gumshoos","Grubbin","Charjabug","Vikavolt","Crabrawler","Crabominable","Oricorio","Cutiefly","Ribombee","Rockruff","Lycanroc","Wishiwashi","Mareanie","Toxapex","Mudbray","Mudsdale","Dewpider","Araquanid","Fomantis","Lurantis","Morelull","Shiinotic","Salandit","Salazzle","Stufful","Bewear","Bounsweet","Steenee","Tsareena","Comfey","Oranguru","Passimian","Wimpod","Golisopod","Sandygast","Palossand","Pyukumuku","Type: Null","Silvally","Minior","Komala","Turtonator","Togedemaru","Mimikyu","Bruxish","Drampa","Dhelmise","Jangmo-o","Hakamo-o","Kommo-o","Tapu Koko","Tapu Lele","Tapu Bulu","Tapu Fini","Cosmog","Cosmoem","Solgaleo","Lunala","Nihilego","Buzzwole","Pheromosa","Xurkitree","Celesteela","Kartana","Guzzlord","Necrozma","Magearna","Marshadow","Poipole","Naganadel","Stakataka","Blacephalon","Zeraora","Meltan","Melmetal","Grookey","Thwackey","Rillaboom","Scorbunny","Raboot","Cinderace","Sobble","Drizzile","Inteleon","Skwovet","Greedent","Rookidee","Corvisquire","Corviknight","Blipbug","Dottler","Orbeetle","Nickit","Thievul","Gossifleur","Eldegoss","Wooloo","Dubwool","Chewtle","Drednaw","Yamper","Boltund","Rolycoly","Carkol","Coalossal","Applin","Flapple","Appletun","Silicobra","Sandaconda","Cramorant","Arrokuda","Barraskewda","Toxel","Toxtricity","Sizzlipede","Centiskorch","Clobbopus","Grapploct","Sinistea","Polteageist","Hatenna","Hattrem","Hatterene","Impidimp","Morgrem","Grimmsnarl","Obstagoon","Perrserker","Cursola","Sirfetch'd","Mr. Rime","Runerigus","Milcery","Alcremie","Falinks","Pincurchin","Snom","Frosmoth","Stonjourner","Eiscue","Indeedee","Morpeko","Cufant","Copperajah","Dracozolt","Arctozolt","Dracovish","Arctovish","Duraludon","Dreepy","Drakloak","Dragapult","Zacian","Zamazenta","Eternatus","Kubfu","Urshifu","Zarude","Regieleki","Regidrago","Glastrier","Spectrier","Calyrex","Wyrdeer","Kleavor","Ursaluna","Basculegion","Sneasler","Overqwil","Enamorus","Sprigatito","Floragato","Meowscarada","Fuecoco","Crocalor","Skeledirge","Quaxly","Quaxwell","Quaquaval","Lechonk","Oinkologne","Tarountula","Spidops","Nymble","Lokix","Pawmi","Pawmo","Pawmot","Tandemaus","Maushold","Fidough","Dachsbun","Smoliv","Dolliv","Arboliva","Squawkabilly","Nacli","Naclstack","Garganacl","Charcadet","Armarouge","Ceruledge","Tadbulb","Bellibolt","Wattrel","Kilowattrel","Maschiff","Mabosstiff","Shroodle","Grafaiai","Bramblin","Brambleghast","Toedscool","Toedscruel","Klawf","Capsakid","Scovillain","Rellor","Rabsca","Flittle","Espathra","Tinkatink","Tinkatuff","Tinkaton","Wiglett","Wugtrio","Bombirdier","Finizen","Palafin","Varoom","Revavroom","Cyclizar","Orthworm","Glimmet","Glimmora","Greavard","Houndstone","Flamigo","Cetoddle","Cetitan","Veluza","Dondozo","Tatsugiri","Annihilape","Clodsire","Farigiraf","Dudunsparce","Kingambit","Great Tusk","Scream Tail","Brute Bonnet","Flutter Mane","Slither Wing","Sandy Shocks","Iron Treads","Iron Bundle","Iron Hands","Iron Jugulis","Iron Moth","Iron Thorns","Frigibax","Arctibax","Baxcalibur","Gimmighoul","Gholdengo","Wo-Chien","Chien-Pao","Ting-Lu","Chi-Yu","Roaring Moon","Iron Valiant","Koraidon","Miraidon","Walking Wake","Iron Leaves","Dipplin","Poltchageist","Sinistcha","Okidogi","Munkidori","Fezandipiti","Ogerpon","Archaludon","Hydrapple","Gouging Fire","Raging Bolt","Iron Boulder","Iron Crown","Terapagos","Pecharunt"];
    for (const nome of nomes) lista[nome] = true;
    return lista;
  })();

  const CAMINHOS = mapa({
    online: ['M22 11.08V12a10 10 0 1 1-5.93-9.14', 'M22 4 12 14.01l-3-3'],
    offline: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z', 'M5.6 5.6l12.8 12.8'],
    inativa: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z', 'M8 12h8'],
    desconhecida: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z', 'M9.6 9.2a2.5 2.5 0 0 1 4.9.6c0 1.7-2.4 2-2.4 3.9', 'M12 17.4h.01'],
    bloqueado: ['M6 11h12a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1Z', 'M8 11V8a4 4 0 0 1 8 0v3'],
    semconexao: ['M2 2l20 20', 'M8.5 16.5a5 5 0 0 1 7 0', 'M5 12.6a10 10 0 0 1 5.1-2.7', 'M19 12.6a10 10 0 0 0-5.1-2.7', 'M12 20h.01'],
    vazio: ['M3 13l3-7h12l3 7v6H3Z', 'M3 13h5l1 3h6l1-3h5'],
    parear: ['M10 13a5 5 0 0 0 7.1 0l2-2a5 5 0 0 0-7.1-7.1l-1 1', 'M14 11a5 5 0 0 0-7.1 0l-2 2a5 5 0 0 0 7.1 7.1l1-1'],
    check: ['M20 6 9 17l-5-5'],
    aviso: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z', 'M12 8v5', 'M12 16.5h.01'],
    shiny: ['M12 3l2 5.2L19.2 10l-5.2 1.8L12 17l-2-5.2L4.8 10 10 8.2Z', 'M19 16l.7 1.8 1.8.7-1.8.7L19 21l-.7-1.8-1.8-.7 1.8-.7Z'],
    drop: ['M12 3l6 7.6a6 6 0 1 1-12 0Z'],
    quedas: ['M12 4l9.5 16h-19Z', 'M12 10v4', 'M12 17h.01'],
    estoque: ['M3 7.5l9-4.5 9 4.5v9l-9 4.5-9-4.5Z', 'M3 7.5l9 4.5 9-4.5', 'M12 12v9'],
    seta: ['M9 6l6 6-6 6']
  });

  const FORMATO = (function () {
    try {
      return new Intl.NumberFormat('pt-BR');
    } catch (erro) {
      return { format: function (n) { return String(n); } };
    }
  })();

  function no(tag, attrs, children) {
    return {
      tag: tag,
      attrs: attrs || {},
      children: (children || []).filter(function (c) {
        return c !== null && c !== undefined && c !== false && c !== '';
      })
    };
  }
  function svg(tag, attrs, children) {
    return { ns: NS_SVG, tag: tag, attrs: attrs || {}, children: children || [] };
  }
  function icone(nome, classeExtra) {
    const caminhos = deMapa(CAMINHOS, nome) || CAMINHOS.desconhecida;
    return svg(
      'svg',
      {
        class: 'icone' + (classeExtra ? ' ' + classeExtra : ''),
        viewBox: '0 0 24 24',
        width: '20',
        height: '20',
        'aria-hidden': 'true',
        focusable: 'false'
      },
      caminhos.map(function (d) { return svg('path', { d: d }); })
    );
  }

  function numero(valor) {
    if (!inteiro(valor)) return '—';
    return FORMATO.format(valor);
  }

  function formatarDuracao(ms) {
    if (!inteiro(ms)) return '—';
    const minutos = Math.floor(ms / 60000);
    if (minutos < 60) return minutos + ' min';
    if (minutos < 1440) return Math.floor(minutos / 60) + ' h ' + (minutos % 60) + ' min';
    return Math.floor(minutos / 1440) + ' d ' + Math.floor((minutos % 1440) / 60) + ' h';
  }

  function tempoRelativo(base, instante) {
    if (!inteiro(base) || !inteiro(instante)) return '';
    let diff = base - instante;
    if (diff < 0) diff = 0;
    if (diff < 1000) return 'agora';
    if (diff < 60000) return 'há ' + Math.floor(diff / 1000) + ' s';
    if (diff < 3600000) return 'há ' + Math.floor(diff / 60000) + ' min';
    if (diff < 86400000) return 'há ' + Math.floor(diff / 3600000) + ' h';
    return 'há ' + Math.floor(diff / 86400000) + ' d';
  }

  function atualizadoTexto(idadeMs) {
    if (!inteiro(idadeMs)) return '';
    if (idadeMs < 1000) return 'Atualizado agora';
    if (idadeMs < 60000) return 'Atualizado há ' + Math.floor(idadeMs / 1000) + ' s';
    if (idadeMs < 3600000) return 'Atualizado há ' + Math.floor(idadeMs / 60000) + ' min';
    return 'Atualizado há ' + Math.floor(idadeMs / 3600000) + ' h';
  }

  function classificar(snapshot, agora) {
    if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) return 'erro';
    if (snapshot.locked === true) return 'bloqueado';
    if (snapshot.locked !== false) return 'erro';
    if (!inteiro(snapshot.asOf) || !inteiro(agora)) return 'erro';
    if (agora - snapshot.asOf > LIMITE_MS) return 'erro';
    if (!Array.isArray(snapshot.accounts) || !Array.isArray(snapshot.events)) return 'erro';
    if (snapshot.accounts.length > 4 || snapshot.events.length > 20) return 'erro';
    return 'aberto';
  }

  function contasValidas(lista) {
    const vistas = Object.create(null);
    const saida = [];
    for (const conta of lista) {
      if (!conta || typeof conta !== 'object' || Array.isArray(conta)) continue;
      if (!Number.isSafeInteger(conta.id) || conta.id < 1 || conta.id > 4) continue;
      if (vistas[conta.id]) continue;
      vistas[conta.id] = true;
      saida.push(conta);
      if (saida.length === 4) break;
    }
    return saida;
  }

  function objetoOuNulo(valor) {
    return valor && typeof valor === 'object' && !Array.isArray(valor) ? valor : null;
  }

  function estoqueTexto(stock) {
    const objeto = objetoOuNulo(stock);
    if (!objeto) return { texto: 'Estoque: ainda não disponível', disponivel: false };
    const partes = [];
    for (const [chave, rotulo] of GRUPO_ESTOQUE) {
      const grupo = objetoOuNulo(objeto[chave]);
      if (!grupo) continue;
      const zerado = grupo.duracaoMs === 0 || grupo.aviso === 'zerado';
      const duracao = zerado ? 'zerado' : formatarDuracao(grupo.duracaoMs);
      const aviso = zerado && grupo.aviso === 'zerado' ? null : deMapa(AVISO_ESTOQUE, grupo.aviso);
      partes.push(rotulo + ': ' + duracao + (aviso ? ' (' + aviso.toLowerCase() + ')' : ''));
    }
    if (!partes.length) return { texto: 'Estoque: ainda não disponível', disponivel: false };
    return { texto: 'Estoque · ' + partes.join(' · '), disponivel: true };
  }

  // ---- abas, seleção por id e detalhe ----

  function presencaDe(conta) {
    return deMapa(PRESENCA, conta && conta.presence) ? conta.presence : 'unknown';
  }

  function especiePermitida(valor) {
    return typeof valor === 'string' && deMapa(ESPECIES, valor) === true;
  }

  function lerUi(ui) {
    if (typeof ui === 'number') return { conta: ui, dropsTodos: false };
    if (ui && typeof ui === 'object') {
      return {
        conta: Number.isSafeInteger(ui.conta) ? ui.conta : null,
        dropsTodos: ui.dropsTodos === true
      };
    }
    return { conta: null, dropsTodos: false };
  }

  function idPresente(contas, id) {
    if (!Number.isSafeInteger(id) || id < 1 || id > 4) return null;
    for (const conta of contas) if (conta.id === id) return id;
    return null;
  }

  function listaDiarias(diaria) {
    const d = objetoOuNulo(diaria) || Object.create(null);
    const pares = [
      ['Voto', deMapa(VOTO, d.vote) || '—'],
      ['Passe', deMapa(PASSE, d.passe) || '—'],
      ['Torre', deMapa(TORRE, d.torre) || '—']
    ];
    return no('dl', { class: 'diarias' }, pares.map(function (par) {
      return no('div', { class: 'diaria' }, [no('dt', {}, [par[0]]), no('dd', {}, [par[1]])]);
    }));
  }

  function localDetalhe(conta, detail) {
    if (presencaDe(conta) !== 'online') return '—';
    const lugar = deMapa(LOCAL, conta.place);
    if (!lugar) return '—';
    if (conta.place === 'hunt' && detail && typeof detail.hunt === 'string' && /^rota-[1-9][0-9]{0,2}$/.test(detail.hunt)) {
      return lugar + ' · ' + detail.hunt;
    }
    return lugar;
  }

  function noConta(conta) {
    const presencaChave = presencaDe(conta);
    const presenca = PRESENCA[presencaChave];
    const sessao = objetoOuNulo(conta.session);
    const local = presencaChave === 'online' ? (deMapa(LOCAL, conta.place) || '—') : '—';
    const dados = [
      ['Sessão', sessao && inteiro(sessao.minutes) ? sessao.minutes + ' min' : '—'],
      ['XP/h', numero(sessao ? sessao.xpH : null)],
      ['Gold/h', numero(sessao ? sessao.goldH : null)],
      ['Abates', numero(sessao ? sessao.kills : null)],
      ['Shinies', numero(sessao ? sessao.shinies : null)],
      ['Drops', numero(sessao ? sessao.drops : null)]
    ];
    const estoque = estoqueTexto(conta.stock);
    const id = conta.id;

    return no('article', {
      class: 'cartao presenca-' + presencaChave,
      'data-presenca': presencaChave,
      'data-acao': 'abrir',
      'data-conta': String(id),
      'aria-labelledby': 'conta-' + id
    }, [
      no('div', { class: 'cartao-topo' }, [
        no('h3', { class: 'cartao-nome', id: 'conta-' + id }, ['Conta ' + id]),
        no('span', { class: 'presenca presenca-' + presencaChave }, [
          icone(presenca.icone),
          no('span', { class: 'presenca-texto' }, [presenca.rotulo])
        ])
      ]),
      no('p', { class: 'cartao-local' }, [
        no('span', { class: 'rotulo-local' }, ['Local']),
        no('span', { class: 'valor-local' }, [local])
      ]),
      no('dl', { class: 'dados' }, dados.map(function (par) {
        return no('div', { class: 'dado' }, [no('dt', {}, [par[0]]), no('dd', {}, [par[1]])]);
      })),
      no('div', { class: 'bloco' }, [
        no('p', { class: 'bloco-titulo' }, ['Diárias']),
        listaDiarias(conta.daily)
      ]),
      no('p', { class: 'estoque' + (estoque.disponivel ? '' : ' estoque-indisponivel') }, [estoque.texto]),
      no('button', {
        class: 'cartao-abrir',
        type: 'button',
        'data-acao': 'abrir',
        'data-conta': String(id),
        'aria-label': 'Ver detalhe da Conta ' + id
      }, [
        no('span', {}, ['Ver detalhe']),
        icone('seta')
      ])
    ]);
  }

  function itensAvisos(eventos, asOf, contas) {
    const ids = Object.create(null);
    for (const conta of contas) ids[conta.id] = true;
    const itens = [];
    for (const evento of eventos.slice(0, 20)) {
      if (!evento || typeof evento !== 'object' || Array.isArray(evento)) continue;
      const tipo = deMapa(TIPO_EVENTO, evento.type);
      const id = Number.isSafeInteger(evento.id) && ids[evento.id] ? evento.id : null;
      const privado = !tipo || id === null;
      const texto = privado ? 'Aviso de uma conta' : tipo.rotulo + ' na Conta ' + id;
      const nomeIcone = privado ? 'aviso' : tipo.icone;
      const classeIcone = privado ? 'aviso-privado' : 'aviso-' + evento.type;
      const quando = tempoRelativo(asOf, evento.at);
      itens.push(no('li', { class: 'aviso' }, [
        icone(nomeIcone, classeIcone),
        no('span', { class: 'aviso-texto' }, [texto]),
        quando ? no('span', { class: 'aviso-quando' }, [quando]) : null
      ]));
    }
    return itens;
  }

  function topo(nota) {
    return no('header', { class: 'topo' }, [
      no('div', { class: 'marca' }, [
        no('span', { class: 'marca-sinal', 'aria-hidden': 'true' }),
        no('span', { class: 'marca-nome' }, ['PokeIdle Multi'])
      ]),
      nota ? no('p', { class: 'topo-nota' }, [nota]) : null
    ]);
  }

  function telaBloqueado() {
    return no('main', {
      id: 'tela',
      class: 'tela tela-bloqueado',
      'data-estado': 'bloqueado',
      'data-anuncio': 'Bloqueado no PC.'
    }, [
      no('section', { class: 'estado estado-bloqueado', 'aria-labelledby': 'titulo-estado' }, [
        icone('bloqueado'),
        no('h1', { id: 'titulo-estado' }, ['Bloqueado no PC']),
        no('p', {}, ['Abra o app no computador para desbloquear.'])
      ])
    ]);
  }

  function telaErro() {
    return no('main', {
      id: 'tela',
      class: 'tela tela-erro',
      'data-estado': 'erro',
      'data-anuncio': 'Sem conexão.'
    }, [
      topo(null),
      no('section', { class: 'estado estado-erro', 'aria-labelledby': 'titulo-estado' }, [
        icone('semconexao'),
        no('h1', { id: 'titulo-estado' }, ['Sem conexão']),
        no('p', {}, ['Os dados foram ocultados porque não foi possível atualizar. Confira se o PC está ligado e se o Tailscale está conectado.']),
        no('button', { class: 'botao', type: 'button', 'data-acao': 'tentar' }, ['Tentar de novo'])
      ])
    ]);
  }

  function telaVazia() {
    return no('main', {
      id: 'tela',
      class: 'tela tela-vazio',
      'data-estado': 'vazio',
      'data-anuncio': 'Nenhuma conta habilitada.'
    }, [
      topo(null),
      no('section', { class: 'estado estado-vazio', 'aria-labelledby': 'titulo-estado' }, [
        icone('vazio'),
        no('h1', { id: 'titulo-estado' }, ['Nenhuma conta']),
        no('p', {}, ['Ative uma conta no PC para ver o resumo aqui.'])
      ])
    ]);
  }

  function anuncioContas(contas) {
    const contagem = { online: 0, offline: 0, unknown: 0, inactive: 0 };
    for (const conta of contas) {
      const chave = deMapa(PRESENCA, conta.presence) ? conta.presence : 'unknown';
      contagem[chave]++;
    }
    const rotulos = [
      ['online', 'online', 'online'],
      ['offline', 'offline', 'offline'],
      ['unknown', 'desconhecida', 'desconhecidas'],
      ['inactive', 'inativa', 'inativas']
    ];
    const partes = [];
    for (const [chave, singular, plural] of rotulos) {
      const n = contagem[chave];
      if (n > 0) partes.push(n + ' ' + (n === 1 ? singular : plural));
    }
    const total = contas.length;
    return total + (total === 1 ? ' conta atualizada: ' : ' contas atualizadas: ') + partes.join(', ') + '.';
  }

  function abas(contas, selecionada) {
    const itens = [];
    const resumoAtiva = selecionada === null;
    itens.push(no('button', {
      type: 'button',
      role: 'tab',
      id: 'aba-resumo',
      class: 'aba aba-resumo' + (resumoAtiva ? ' aba-ativa' : ''),
      'aria-selected': resumoAtiva ? 'true' : 'false',
      'aria-controls': 'painel',
      tabindex: resumoAtiva ? '0' : '-1',
      'data-acao': 'aba',
      'data-conta': 'resumo'
    }, [
      no('span', { class: 'aba-nome' }, ['Resumo'])
    ]));
    for (const conta of contas) {
      const chave = presencaDe(conta);
      const presenca = PRESENCA[chave];
      const ativa = selecionada === conta.id;
      itens.push(no('button', {
        type: 'button',
        role: 'tab',
        id: 'aba-conta-' + conta.id,
        class: 'aba presenca-' + chave + (ativa ? ' aba-ativa' : ''),
        'data-presenca': chave,
        'aria-selected': ativa ? 'true' : 'false',
        'aria-controls': 'painel',
        tabindex: ativa ? '0' : '-1',
        'data-acao': 'aba',
        'data-conta': String(conta.id)
      }, [
        no('span', { class: 'aba-nome' }, ['Conta ' + conta.id]),
        no('span', { class: 'aba-presenca' }, [
          icone(presenca.icone),
          no('span', { class: 'aba-presenca-texto' }, [presenca.rotulo]),
          no('span', { class: 'aba-presenca-curta' }, ['Incerta'])
        ])
      ]));
    }
    return no('nav', { class: 'abas', 'aria-label': 'Trocar de conta' }, [
      no('div', { class: 'abas-lista', role: 'tablist', 'aria-label': 'Resumo e contas' }, itens)
    ]);
  }

  function painel(rotulo, filhos) {
    return no('section', {
      id: 'painel',
      class: 'painel',
      role: 'tabpanel',
      'aria-labelledby': rotulo,
      tabindex: '0'
    }, filhos);
  }

  function secao(titulo, filhos) {
    return no('section', { class: 'detalhe-secao' }, [
      no('h2', { class: 'secao-titulo' }, [titulo])
    ].concat(filhos));
  }

  function telaResumo(contas, eventos, asOf, agora) {
    const idade = Math.max(0, agora - asOf);
    const itens = itensAvisos(eventos, asOf, contas);
    const avisos = [no('h2', { class: 'avisos-titulo' }, ['Avisos recentes'])];
    if (!itens.length) avisos.push(no('p', { class: 'vazio-avisos' }, ['Nenhum aviso recente.']));
    else avisos.push(no('ul', { class: 'avisos-lista' }, itens));
    return no('main', {
      id: 'tela',
      class: 'tela tela-contas',
      'data-estado': 'contas',
      'data-vista': 'resumo',
      'data-conta-selecionada': 'resumo',
      'data-anuncio': anuncioContas(contas)
    }, [
      topo(atualizadoTexto(idade)),
      no('h1', { class: 'sr-only' }, ['Resumo das contas']),
      painel('aba-resumo', [
        no('section', { class: 'cartoes', 'aria-label': 'Contas' }, contas.map(noConta)),
        no('section', { class: 'avisos', 'aria-label': 'Avisos recentes' }, avisos)
      ]),
      abas(contas, null)
    ]);
  }

  function itensAvisosDaConta(eventos, asOf, id) {
    const itens = [];
    const lista = Array.isArray(eventos) ? eventos.slice(0, 20) : [];
    for (const evento of lista) {
      if (!evento || typeof evento !== 'object' || Array.isArray(evento)) continue;
      if (evento.id !== id) continue;
      const tipo = deMapa(TIPO_EVENTO, evento.type);
      const privado = !tipo;
      const texto = privado ? 'Aviso de uma conta' : tipo.rotulo + ' na Conta ' + id;
      const nomeIcone = privado ? 'aviso' : tipo.icone;
      const classeIcone = privado ? 'aviso-privado' : 'aviso-' + evento.type;
      const quando = tempoRelativo(asOf, evento.at);
      itens.push(no('li', { class: 'aviso' }, [
        icone(nomeIcone, classeIcone),
        no('span', { class: 'aviso-texto' }, [texto]),
        quando ? no('span', { class: 'aviso-quando' }, [quando]) : null
      ]));
    }
    return itens;
  }

  function cartaoMembro(membro, ativo) {
    const especie = especiePermitida(membro.species) ? membro.species : null;
    const nome = especie || '—';
    const nivel = inteiro(membro.level) && membro.level > 0 ? FORMATO.format(membro.level) : '—';
    const hp = inteiro(membro.hpPct) && membro.hpPct <= 100 ? membro.hpPct : null;
    const xph = objetoOuNulo(membro) && membro.xpH !== null && membro.xpH !== undefined ? numero(membro.xpH) : '—';
    const barra = hp === null
      ? no('div', { class: 'hp-trilho', 'aria-hidden': 'true' })
      : no('progress', {
          class: 'hp-barra' + (hp <= 25 ? ' hp-baixo' : hp <= 50 ? ' hp-medio' : ''),
          role: 'progressbar',
          max: '100',
          value: String(hp),
          'aria-valuemin': '0',
          'aria-valuemax': '100',
          'aria-valuenow': String(hp),
          'aria-valuetext': 'HP ' + hp + '%',
          'aria-label': nome === '—' ? 'HP' : 'HP de ' + nome
        }, [hp + '%']);
    return no('article', {
      class: 'membro' + (ativo ? ' membro-ativo' : ''),
      'data-ativo': ativo ? 'true' : 'false',
      'data-hp': hp === null ? 'nulo' : String(hp)
    }, [
      no('div', { class: 'membro-topo' }, [
        no('h3', { class: 'membro-nome' }, [nome]),
        no('span', { class: 'membro-nivel' }, ['Nível ' + nivel])
      ]),
      ativo ? no('p', { class: 'membro-selo' }, ['Ativo']) : null,
      no('div', { class: 'membro-hp' }, [
        barra,
        no('span', { class: 'membro-hp-texto' }, [hp === null ? 'HP —' : 'HP ' + hp + '%'])
      ]),
      no('dl', { class: 'membro-dados' }, [
        no('dt', {}, ['XP/h']),
        no('dd', {}, [xph])
      ])
    ]);
  }

  function conteudoEquipe(detail) {
    if (!detail) return [no('p', { class: 'detalhe-vazio' }, ['—'])];
    const team = detail.team;
    if (!Array.isArray(team)) return [no('p', { class: 'detalhe-vazio' }, ['—'])];
    if (!team.length) return [no('p', { class: 'detalhe-vazio' }, ['Nenhum Pokémon na equipe.'])];
    const limite = Math.min(team.length, 6);
    const ativo = Number.isSafeInteger(detail.activeIndex) && detail.activeIndex >= 0 && detail.activeIndex < limite
      ? detail.activeIndex : null;
    const cartoes = [];
    for (let i = 0; i < limite; i++) {
      const membro = objetoOuNulo(team[i]);
      if (!membro) continue;
      cartoes.push(cartaoMembro(membro, ativo === i));
    }
    if (!cartoes.length) return [no('p', { class: 'detalhe-vazio' }, ['—'])];
    return [no('div', { class: 'equipe' }, cartoes)];
  }

  function conteudoDrops(detail, verTodos) {
    if (!detail) return [no('p', { class: 'detalhe-vazio' }, ['—'])];
    const drops = objetoOuNulo(detail.drops);
    if (!drops) return [no('p', { class: 'detalhe-vazio' }, ['—'])];
    const visiveis = [];
    const todos = [];
    for (const [chave, rotulo] of DROPS) {
      const valor = inteiro(drops[chave]) ? drops[chave] : null;
      const item = no('div', { class: 'drop-item' + (valor === null || valor === 0 ? ' drop-zero' : '') }, [
        no('dt', {}, [rotulo]),
        no('dd', {}, [valor === null ? '—' : FORMATO.format(valor)])
      ]);
      todos.push(item);
      if (valor !== null && valor > 0) visiveis.push(item);
    }
    const lista = verTodos ? todos : visiveis;
    const filhos = [];
    if (lista.length) filhos.push(no('dl', { class: 'drops' }, lista));
    else filhos.push(no('p', { class: 'detalhe-vazio' }, ['Nenhum drop nesta sessão.']));
    filhos.push(no('button', {
      class: 'botao botao-secundario botao-mini',
      type: 'button',
      'data-acao': verTodos ? 'ver-menos' : 'ver-todos',
      'aria-expanded': verTodos ? 'true' : 'false'
    }, [verTodos ? 'Ver menos' : 'Ver todos']));
    return filhos;
  }

  function conteudoTorre(detail) {
    const torre = objetoOuNulo(detail && detail.tower);
    const andar = torre && inteiro(torre.floor) && torre.floor > 0 ? FORMATO.format(torre.floor) : '—';
    const alvo = torre && inteiro(torre.goal) && torre.goal > 0 ? FORMATO.format(torre.goal) : '—';
    return [no('dl', { class: 'dados dados-torre' }, [
      no('div', { class: 'dado' }, [no('dt', {}, ['Andar']), no('dd', {}, [andar])]),
      no('div', { class: 'dado' }, [no('dt', {}, ['Alvo']), no('dd', {}, [alvo])])
    ])];
  }

  function conteudoAvisosConta(eventos, asOf, id) {
    const itens = itensAvisosDaConta(eventos, asOf, id);
    if (!itens.length) return [no('p', { class: 'vazio-avisos' }, ['Nenhum aviso recente desta conta.'])];
    return [no('ul', { class: 'avisos-lista' }, itens)];
  }

  function telaDetalhe(conta, contas, eventos, asOf, agora, dropsTodos) {
    const id = conta.id;
    const chave = presencaDe(conta);
    const presenca = PRESENCA[chave];
    const idade = Math.max(0, agora - asOf);
    const detail = objetoOuNulo(conta.detail);
    const problema = detail ? deMapa(PROBLEMA, detail.problem) : null;
    const sessao = objetoOuNulo(conta.session);
    const estoque = estoqueTexto(conta.stock);
    const sessaoDados = [
      ['Tempo', sessao && inteiro(sessao.minutes) ? sessao.minutes + ' min' : '—'],
      ['XP/h', numero(sessao ? sessao.xpH : null)],
      ['Gold/h', numero(sessao ? sessao.goldH : null)],
      ['Abates', numero(sessao ? sessao.kills : null)],
      ['Shinies', numero(sessao ? sessao.shinies : null)],
      ['Capturas', numero(detail ? detail.captures : null)],
      ['Shinies vistos', numero(detail ? detail.shiniesSeen : null)]
    ];
    const filhos = [
      no('header', { class: 'detalhe-cabecalho' }, [
        no('div', { class: 'detalhe-topo' }, [
          no('h1', { class: 'detalhe-nome', id: 'detalhe-titulo' }, ['Conta ' + id]),
          no('span', { class: 'presenca presenca-' + chave }, [
            icone(presenca.icone),
            no('span', { class: 'presenca-texto' }, [presenca.rotulo])
          ])
        ]),
        no('p', { class: 'detalhe-meta' }, [
          no('span', { class: 'detalhe-atualizado' }, [atualizadoTexto(idade)]),
          problema ? no('span', { class: 'detalhe-problema', 'data-problema': detail.problem }, ['Problema: ' + problema]) : null
        ])
      ])
    ];
    if (!detail) filhos.push(no('p', { class: 'detalhe-indisponivel' }, ['O detalhe desta conta ainda não está disponível.']));
    filhos.push(secao('Local', [no('p', { class: 'detalhe-local' }, [
      no('span', { class: 'valor-local' }, [localDetalhe(conta, detail)])
    ])]));
    filhos.push(secao('Sessão', [no('dl', { class: 'dados' }, sessaoDados.map(function (par) {
      return no('div', { class: 'dado' }, [no('dt', {}, [par[0]]), no('dd', {}, [par[1]])]);
    }))]));
    filhos.push(secao('Equipe', conteudoEquipe(detail)));
    filhos.push(secao('Drops por categoria', conteudoDrops(detail, dropsTodos)));
    filhos.push(secao('Torre', conteudoTorre(detail)));
    filhos.push(secao('Diárias', [listaDiarias(conta.daily)]));
    filhos.push(secao('Estoque', [no('p', { class: 'estoque' + (estoque.disponivel ? '' : ' estoque-indisponivel') }, [estoque.texto])]));
    filhos.push(secao('Avisos recentes', conteudoAvisosConta(eventos, asOf, id)));
    return no('main', {
      id: 'tela',
      class: 'tela tela-detalhe',
      'data-estado': 'contas',
      'data-vista': 'detalhe',
      'data-conta-selecionada': String(id),
      'data-anuncio': 'Conta ' + id + ', ' + presenca.rotulo + '. Detalhe.'
    }, [
      topo(null),
      painel('aba-conta-' + id, filhos),
      abas(contas, id)
    ]);
  }

  function render(snapshot, agora, ui) {
    const estado = classificar(snapshot, agora);
    if (estado === 'bloqueado') return telaBloqueado();
    if (estado === 'erro') return telaErro();
    const contas = contasValidas(snapshot.accounts);
    if (!contas.length) return telaVazia();
    const opcoes = lerUi(ui);
    const id = idPresente(contas, opcoes.conta);
    if (id === null) return telaResumo(contas, snapshot.events, snapshot.asOf, agora);
    let conta = null;
    for (const candidata of contas) {
      if (candidata.id === id) { conta = candidata; break; }
    }
    return telaDetalhe(conta, contas, snapshot.events, snapshot.asOf, agora, opcoes.dropsTodos);
  }

  function renderCarregando() {
    return no('main', {
      id: 'tela',
      class: 'tela tela-carregando',
      'data-estado': 'carregando',
      'data-anuncio': 'Carregando.',
      'aria-busy': 'true'
    }, [
      topo(null),
      no('section', { class: 'estado estado-carregando', 'aria-labelledby': 'titulo-estado' }, [
        no('span', { class: 'girando', 'aria-hidden': 'true' }),
        no('h1', { id: 'titulo-estado' }, ['Carregando…']),
        no('p', {}, ['Buscando o resumo no PC.'])
      ])
    ]);
  }

  const PASSOS_PAREAMENTO = mapa({
    codigo: true,
    aguardando: true,
    aprovado: true,
    negado: true
  });
  const MOTIVOS_NEGADO = mapa({
    expirado: 'O pedido expirou. Gere um novo código no PC e tente de novo.',
    negado: 'O pareamento foi negado no PC. Gere um novo código e tente de novo.',
    cancelado: 'Você cancelou o pareamento. Gere um novo código no PC para tentar de novo.',
    despareado: 'Este aparelho foi despareado. Gere um novo código no PC para parear de novo.',
    origem: 'Endereço inválido. Abra o app pelo endereço HTTPS do PC.'
  });
  const ERROS_PAREAMENTO = mapa({
    'codigo-invalido': 'Digite os 8 dígitos do código que aparece no PC.',
    'negado': 'Código incorreto ou expirado. Gere um novo código no PC.',
    'limite': 'Muitas tentativas. Aguarde um pouco antes de tentar de novo.',
    'origem': 'Endereço inválido. Abra o app pelo endereço HTTPS do PC.',
    'rede': 'Sem conexão com o PC. Verifique se ele está ligado.',
    'formato': 'O PC não aceitou os dados. Tente de novo.',
    'resposta': 'Resposta inesperada do PC. Tente de novo.',
    'chave': 'Não foi possível gerar a chave deste aparelho.',
    'ja-pareado': 'Este aparelho já está pareado.'
  });
  const IMPRESSAO_RE = /^[0-9A-F]{4}(?:-[0-9A-F]{4}){3}$/;
  const IMPRESSAO_VAZIA = '————-————-————-————';

  function renderPareamentoLegado() {
    return no('main', {
      id: 'tela',
      class: 'tela tela-pareamento',
      'data-estado': 'pareamento',
      'data-anuncio': 'Parear celular. Digite o código de 8 dígitos mostrado no PC.'
    }, [
      topo(null),
      no('section', { class: 'pareamento', 'aria-labelledby': 'pareamento-titulo' }, [
        no('div', { class: 'pareamento-cabecalho' }, [
          icone('parear'),
          no('h1', { id: 'pareamento-titulo' }, ['Parear celular'])
        ]),
        no('p', { class: 'pareamento-desc' }, ['Digite o código de 8 dígitos que aparece no PC.']),
        no('div', { class: 'campo' }, [
          no('label', { for: 'codigo' }, ['Código de pareamento']),
          no('input', {
            id: 'codigo',
            name: 'codigo',
            type: 'text',
            inputmode: 'numeric',
            pattern: '[0-9]*',
            maxlength: '8',
            autocomplete: 'off',
            autocapitalize: 'off',
            spellcheck: 'false',
            placeholder: '00000000',
            'aria-describedby': 'codigo-ajuda'
          })
        ]),
        no('button', { class: 'botao', type: 'button', 'data-acao': 'parear' }, ['Parear']),
        no('p', { class: 'ajuda', id: 'codigo-ajuda' }, ['O pareamento ainda não está ativo nesta versão.'])
      ])
    ]);
  }

  function telaPareamentoBase(passo, anuncio, filhos) {
    return no('main', {
      id: 'tela',
      class: 'tela tela-pareamento',
      'data-estado': 'pareamento',
      'data-passo': passo,
      'data-anuncio': anuncio
    }, [
      topo(null),
      no('section', { class: 'pareamento', 'aria-labelledby': 'pareamento-titulo' }, filhos)
    ]);
  }

  function telaPareamentoCodigo(estado) {
    const erro = deMapa(ERROS_PAREAMENTO, estado.erro);
    return telaPareamentoBase('codigo', erro || 'Parear celular. Digite o código de 8 dígitos mostrado no PC.', [
      no('div', { class: 'pareamento-cabecalho' }, [
        icone('parear'),
        no('h1', { id: 'pareamento-titulo' }, ['Parear celular'])
      ]),
      no('p', { class: 'pareamento-desc' }, ['Digite o código de 8 dígitos que aparece no PC.']),
      no('div', { class: 'campo' }, [
        no('label', { for: 'codigo' }, ['Código de pareamento']),
        no('input', {
          id: 'codigo',
          name: 'codigo',
          type: 'text',
          inputmode: 'numeric',
          pattern: '[0-9]*',
          maxlength: '8',
          autocomplete: 'off',
          autocapitalize: 'off',
          spellcheck: 'false',
          placeholder: '00000000',
          'aria-describedby': 'codigo-ajuda'
        })
      ]),
      erro ? no('p', { class: 'aviso-erro', role: 'alert' }, [erro]) : null,
      no('button', { class: 'botao', type: 'button', 'data-acao': 'parear' }, ['Parear']),
      no('p', { class: 'ajuda', id: 'codigo-ajuda' }, [
        'O código vale por 90 segundos. Para gerar outro, abra Ajustes → Celular no PC e escolha Gerar código.'
      ])
    ]);
  }

  function telaPareamentoAguardando(estado) {
    const impressao = typeof estado.impressao === 'string' && IMPRESSAO_RE.test(estado.impressao)
      ? estado.impressao
      : IMPRESSAO_VAZIA;
    return telaPareamentoBase('aguardando',
      'Aguardando aprovação no PC. Compare a impressão da chave.', [
        no('div', { class: 'pareamento-cabecalho' }, [
          icone('parear'),
          no('h1', { id: 'pareamento-titulo' }, ['Aguardando aprovação no PC'])
        ]),
        no('p', { class: 'pareamento-desc' }, [
          'Só aprove se a impressão da chave for igual nos dois aparelhos. Se for diferente, cancele.'
        ]),
        no('div', { class: 'impressao-bloco' }, [
          no('span', { class: 'impressao-rotulo' }, ['Impressão da chave']),
          no('code', { class: 'impressao', 'aria-label': 'Impressão da chave ' + impressao }, [impressao])
        ]),
        no('p', { class: 'ajuda' }, [
          'Aprove no PC; verificando a cada ' + INTERVALO_APROVACAO_SEGUNDOS + ' s. O pedido expira em 60 segundos.'
        ]),
        no('button', { class: 'botao', type: 'button', 'data-acao': 'japrovei' }, ['Já aprovei']),
        no('button', { class: 'botao botao-secundario', type: 'button', 'data-acao': 'cancelar' }, ['Cancelar'])
      ]);
  }

  function telaPareamentoAprovado() {
    return telaPareamentoBase('aprovado', 'Aparelho pareado.', [
      no('div', { class: 'pareamento-cabecalho' }, [
        icone('check'),
        no('h1', { id: 'pareamento-titulo' }, ['Aparelho pareado'])
      ]),
      no('p', { class: 'pareamento-desc' }, [
        'O PC aprovou este celular. O resumo vai carregar sozinho.'
      ]),
      no('button', { class: 'botao', type: 'button', 'data-acao': 'continuar' }, ['Ver resumo'])
    ]);
  }

  function telaPareamentoNegado(estado) {
    const motivo = deMapa(MOTIVOS_NEGADO, estado.motivo) || MOTIVOS_NEGADO.expirado;
    return telaPareamentoBase('negado', 'Pareamento não aprovado.', [
      no('div', { class: 'pareamento-cabecalho' }, [
        icone('aviso'),
        no('h1', { id: 'pareamento-titulo' }, ['Pareamento não aprovado'])
      ]),
      no('p', { class: 'pareamento-desc' }, [motivo]),
      no('button', { class: 'botao', type: 'button', 'data-acao': 'novo' }, ['Tentar novamente'])
    ]);
  }

  function renderPareamento(estado) {
    if (estado === undefined || estado === null) return renderPareamentoLegado();
    const passo = estado && deMapa(PASSOS_PAREAMENTO, estado.passo) ? estado.passo : 'codigo';
    if (passo === 'aguardando') return telaPareamentoAguardando(estado);
    if (passo === 'aprovado') return telaPareamentoAprovado();
    if (passo === 'negado') return telaPareamentoNegado(estado);
    return telaPareamentoCodigo(estado || {});
  }

  function renderFalha(titulo, texto) {
    return no('main', {
      id: 'tela',
      class: 'tela tela-erro',
      'data-estado': 'erro',
      'data-anuncio': titulo + '.'
    }, [
      topo(null),
      no('section', { class: 'estado estado-erro', 'aria-labelledby': 'titulo-estado' }, [
        icone('semconexao'),
        no('h1', { id: 'titulo-estado' }, [titulo]),
        no('p', {}, [texto]),
        no('button', { class: 'botao', type: 'button', 'data-acao': 'tentar' }, ['Tentar de novo'])
      ])
    ]);
  }

  // ---- DOM: monta a árvore pura sem HTML cru ----

  function criarNo(doc, especificacao) {
    if (typeof especificacao === 'string' || typeof especificacao === 'number') {
      return doc.createTextNode(String(especificacao));
    }
    const elemento = especificacao.ns
      ? doc.createElementNS(especificacao.ns, especificacao.tag)
      : doc.createElement(especificacao.tag);
    const attrs = especificacao.attrs || {};
    for (const nome of Object.keys(attrs)) {
      const valor = attrs[nome];
      if (valor === false || valor === null || valor === undefined) continue;
      elemento.setAttribute(nome, String(valor));
    }
    for (const filho of especificacao.children || []) elemento.appendChild(criarNo(doc, filho));
    return elemento;
  }

  function aplicar(raiz, arvore) {
    if (!raiz || !arvore) return;
    const doc = raiz.ownerDocument || (typeof document !== 'undefined' ? document : null);
    if (!doc) return;
    const attrs = arvore.attrs || {};
    if (typeof raiz.getAttributeNames === 'function') {
      for (const nome of raiz.getAttributeNames()) {
        if (!Object.prototype.hasOwnProperty.call(attrs, nome)) raiz.removeAttribute(nome);
      }
    }
    for (const nome of Object.keys(attrs)) {
      const valor = attrs[nome];
      if (valor === false || valor === null || valor === undefined) continue;
      raiz.setAttribute(nome, String(valor));
    }
    while (raiz.firstChild) raiz.removeChild(raiz.firstChild);
    for (const filho of arvore.children || []) raiz.appendChild(criarNo(doc, filho));
  }

  // ---- Controlador: 10 s visível, sem sobreposição, descarta resposta tardia ----

  function iniciarAtualizacao(opcoes) {
    const doc = opcoes.documento;
    const janela = opcoes.janela;
    const ler = opcoes.ler;
    const mostrar = opcoes.mostrar;
    const agora = opcoes.agora || function () { return Date.now(); };
    const intervaloMs = typeof opcoes.intervaloMs === 'number' ? opcoes.intervaloMs : INTERVALO_MS;
    const validadeMs = typeof opcoes.validadeMs === 'number' ? opcoes.validadeMs : LIMITE_MS;
    const definirIntervalo = opcoes.definirIntervalo || function (fn, ms) { return setInterval(fn, ms); };
    const cancelarIntervalo = opcoes.cancelarIntervalo || function (id) { clearInterval(id); };
    const definirTempo = opcoes.definirTempo || function (fn, ms) { return setTimeout(fn, ms); };
    const cancelarTempo = opcoes.cancelarTempo || function (id) { clearTimeout(id); };

    let ativo = false;
    let emVoo = false;
    let geracao = 0;
    let idIntervalo = null;
    let idValidade = null;
    let selecao = null;
    let dropsTodos = false;
    let ultimaResposta = null;
    let inicioResposta = 0;

    function visivel() {
      return doc.hidden !== true && doc.visibilityState !== 'hidden';
    }
    function pararValidade() {
      if (idValidade !== null) {
        cancelarTempo(idValidade);
        idValidade = null;
      }
    }
    function pararIntervalo() {
      if (idIntervalo !== null) {
        cancelarIntervalo(idIntervalo);
        idIntervalo = null;
      }
    }
    function limparTela() {
      geracao++;
      emVoo = false;
      ultimaResposta = null;
      selecao = null;
      dropsTodos = false;
      pararValidade();
      mostrar(renderCarregando());
    }
    function falhar(erro) {
      pararValidade();
      emVoo = false;
      ultimaResposta = null;
      selecao = null;
      dropsTodos = false;
      const arvore = typeof opcoes.renderErro === 'function'
        ? opcoes.renderErro(erro, agora())
        : render(null, agora());
      mostrar(arvore);
      if (typeof opcoes.aoErro === 'function') {
        try { opcoes.aoErro(erro); } catch (ignorado) { /* ignora */ }
      }
    }
    function idSelecionavel(resposta, quando, id) {
      if (!Number.isSafeInteger(id) || id < 1 || id > 4) return null;
      if (classificar(resposta, quando) !== 'aberto') return null;
      for (const conta of contasValidas(resposta.accounts)) {
        if (conta.id === id) return id;
      }
      return null;
    }
    function quandoAtual() {
      return ultimaResposta.asOf + Math.max(0, agora() - inicioResposta);
    }
    function reRenderizar() {
      if (!ultimaResposta) return;
      mostrar(render(ultimaResposta, quandoAtual(), { conta: selecao, dropsTodos: dropsTodos }));
    }
    function buscar() {
      if (!ativo || !visivel() || emVoo) return;
      const minha = ++geracao;
      emVoo = true;
      const inicio = agora();
      if (idValidade === null) {
        idValidade = definirTempo(function () {
          if (!ativo) return;
          idValidade = null;
          geracao++;
          falhar();
        }, validadeMs);
      }
      let promessa;
      try {
        promessa = Promise.resolve(ler());
      } catch (erro) {
        promessa = Promise.reject(erro);
      }
      promessa.then(function (resposta) {
        if (!ativo || minha !== geracao || !visivel()) return;
        emVoo = false;
        const decorrido = Math.max(0, agora() - inicio);
        const quando = objetoOuNulo(resposta) && inteiro(resposta.asOf) ? resposta.asOf + decorrido : agora();
        if (classificar(resposta, quando) === 'aberto' && contasValidas(resposta.accounts).length > 0) {
          ultimaResposta = resposta;
          inicioResposta = inicio;
          selecao = idSelecionavel(resposta, quando, selecao);
        } else {
          ultimaResposta = null;
          selecao = null;
        }
        if (selecao === null) dropsTodos = false;
        mostrar(render(resposta, quando, { conta: selecao, dropsTodos: dropsTodos }));
        pararValidade();
        idValidade = definirTempo(function () {
          if (!ativo) return;
          idValidade = null;
          geracao++;
          falhar();
        }, validadeMs);
      }, function (erro) {
        if (!ativo || minha !== geracao || !visivel()) return;
        falhar(erro);
      });
    }
    function iniciarIntervalo() {
      pararIntervalo();
      idIntervalo = definirIntervalo(function () { buscar(); }, intervaloMs);
    }
    function aoMudarVisibilidade() {
      if (!ativo) return;
      if (visivel()) {
        iniciarIntervalo();
        buscar();
      } else {
        pararIntervalo();
        limparTela();
      }
    }
    function aoPageHide() {
      if (!ativo) return;
      pararIntervalo();
      limparTela();
    }
    function aoPageShow() {
      if (!ativo) return;
      if (visivel()) {
        iniciarIntervalo();
        buscar();
      }
    }
    function iniciar() {
      if (ativo) return;
      ativo = true;
      doc.addEventListener('visibilitychange', aoMudarVisibilidade);
      janela.addEventListener('pagehide', aoPageHide);
      janela.addEventListener('pageshow', aoPageShow);
      limparTela();
      if (visivel()) {
        iniciarIntervalo();
        buscar();
      }
    }
    function parar() {
      if (!ativo) return;
      ativo = false;
      geracao++;
      emVoo = false;
      pararIntervalo();
      pararValidade();
      doc.removeEventListener('visibilitychange', aoMudarVisibilidade);
      janela.removeEventListener('pagehide', aoPageHide);
      janela.removeEventListener('pageshow', aoPageShow);
    }
    function tentar() {
      buscar();
    }
    function selecionar(valor) {
      if (!ativo || !ultimaResposta) return false;
      let alvo = valor;
      if (alvo === 'resumo' || alvo === null || alvo === undefined) alvo = null;
      else if (typeof alvo === 'string' && /^[1-4]$/.test(alvo)) alvo = Number(alvo);
      if (alvo !== null) {
        if (!Number.isSafeInteger(alvo) || alvo < 1 || alvo > 4) return false;
        if (idSelecionavel(ultimaResposta, quandoAtual(), alvo) !== alvo) return false;
      }
      if (alvo === selecao) return true;
      selecao = alvo;
      dropsTodos = false;
      reRenderizar();
      return true;
    }
    function alternarDrops() {
      if (!ativo || !ultimaResposta || selecao === null) return false;
      dropsTodos = !dropsTodos;
      reRenderizar();
      return dropsTodos;
    }
    return {
      iniciar: iniciar,
      parar: parar,
      tentar: tentar,
      buscar: buscar,
      selecionar: selecionar,
      alternarDrops: alternarDrops,
      selecaoAtual: function () { return selecao; },
      dropsTodosAtual: function () { return dropsTodos; }
    };
  }

  // ---- main pequeno: lê só de fetchSnapshot injetável ----

  function atributoDoAlvo(alvo, nome) {
    let atual = alvo;
    while (atual && typeof atual === 'object') {
      if (typeof atual.getAttribute === 'function') {
        const valor = atual.getAttribute(nome);
        if (valor !== null && valor !== undefined && valor !== '') return valor;
      }
      atual = atual.parentNode || atual.parentElement || null;
    }
    return null;
  }

  function acaoDoAlvo(alvo) {
    return atributoDoAlvo(alvo, 'data-acao');
  }

  function coletarAbas(raiz) {
    const abas = [];
    (function andar(noh) {
      if (!noh || typeof noh !== 'object') return;
      if (typeof noh.getAttribute === 'function' && noh.getAttribute('role') === 'tab' &&
          noh.getAttribute('data-conta') !== null) abas.push(noh);
      for (const filho of noh.childNodes || []) andar(filho);
    })(raiz);
    return abas;
  }

  function acharAba(raiz, conta) {
    for (const aba of coletarAbas(raiz)) {
      if (aba.getAttribute('data-conta') === String(conta)) return aba;
    }
    return null;
  }

  function acharBotaoAcao(raiz, acao) {
    const pilha = [raiz];
    while (pilha.length) {
      const no = pilha.shift();
      if (!no || typeof no !== 'object') continue;
      if (typeof no.getAttribute === 'function' && no.getAttribute('data-acao') === acao) return no;
      for (const filho of no.childNodes || []) pilha.push(filho);
    }
    return null;
  }

  function focar(no) {
    if (no && typeof no.focus === 'function') {
      try { no.focus(); } catch (erro) { /* ignora */ }
    }
  }

  function contemNo(raiz, alvo) {
    if (!raiz || !alvo) return false;
    const pilha = [raiz];
    while (pilha.length) {
      const no = pilha.pop();
      if (no === alvo) return true;
      if (!no || typeof no !== 'object') continue;
      for (const filho of no.childNodes || []) pilha.push(filho);
    }
    return false;
  }

  // Identidade estável para reencontrar o elemento focado depois do redesenho.
  // Só usa atributos que o próprio renderer emite (id ou data-acao/data-conta).
  function identidadeDeFoco(no) {
    if (!no || typeof no.getAttribute !== 'function') return null;
    const id = no.getAttribute('id');
    if (typeof id === 'string' && id) return { id: id };
    const acao = no.getAttribute('data-acao');
    if (typeof acao !== 'string' || !acao) return null;
    const conta = no.getAttribute('data-conta');
    return { acao: acao, conta: typeof conta === 'string' ? conta : null };
  }

  function acharPorIdentidade(raiz, ident) {
    if (!raiz || !ident) return null;
    const pilha = [raiz];
    while (pilha.length) {
      const no = pilha.pop();
      if (!no || typeof no !== 'object') continue;
      if (typeof no.getAttribute === 'function') {
        if (ident.id) {
          if (no.getAttribute('id') === ident.id) return no;
        } else if (no.getAttribute('data-acao') === ident.acao) {
          const conta = no.getAttribute('data-conta');
          if (ident.conta === null || (typeof conta === 'string' && conta === ident.conta)) return no;
        }
      }
      for (const filho of no.childNodes || []) pilha.push(filho);
    }
    return null;
  }

  // Volta ao topo em troca de conta/aba. Sem animação quando o aparelho pede
  // menos movimento.
  function rolarParaTopo(win) {
    if (!win || typeof win.scrollTo !== 'function') return;
    let reduzido = false;
    try {
      if (typeof win.matchMedia === 'function') {
        const consulta = win.matchMedia('(prefers-reduced-motion: reduce)');
        reduzido = !!(consulta && consulta.matches);
      }
    } catch (erro) { /* sem preferência detectável: usa o caminho animado */ }
    try {
      if (reduzido) win.scrollTo(0, 0);
      else win.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
    } catch (erro) {
      try { win.scrollTo(0, 0); } catch (ignorado) { /* ignora */ }
    }
  }

  function tratarAcaoDeContas(controlador, tela, evento) {
    if (!controlador || !evento) return false;
    const alvo = evento.target;
    const acao = acaoDoAlvo(alvo);
    if (acao === 'aba') {
      const dado = atributoDoAlvo(alvo, 'data-conta');
      if (dado === 'resumo') {
        controlador.selecionar(null);
        focar(acharAba(tela, 'resumo'));
        return true;
      }
      if (typeof dado === 'string' && /^[1-4]$/.test(dado)) {
        if (controlador.selecionar(Number(dado))) focar(acharAba(tela, dado));
      }
      return true;
    }
    if (acao === 'abrir') {
      const dado = atributoDoAlvo(alvo, 'data-conta');
      if (typeof dado === 'string' && /^[1-4]$/.test(dado)) {
        if (controlador.selecionar(Number(dado))) focar(acharAba(tela, dado));
        return true;
      }
      return false;
    }
    if (acao === 'ver-todos' || acao === 'ver-menos') {
      if (typeof controlador.alternarDrops === 'function') controlador.alternarDrops();
      focar(acharBotaoAcao(tela, acao === 'ver-todos' ? 'ver-menos' : 'ver-todos'));
      return true;
    }
    return false;
  }

  function tratarTeclaDeAbas(controlador, tela, evento) {
    if (!controlador || !evento) return;
    const tecla = evento.key;
    if (tecla !== 'ArrowLeft' && tecla !== 'ArrowRight' && tecla !== 'Home' && tecla !== 'End') return;
    const alvo = evento.target;
    if (!alvo || typeof alvo.getAttribute !== 'function' || alvo.getAttribute('role') !== 'tab') return;
    const abas = coletarAbas(tela);
    let indice = abas.indexOf(alvo);
    if (indice < 0) return;
    if (tecla === 'ArrowLeft') indice = (indice - 1 + abas.length) % abas.length;
    else if (tecla === 'ArrowRight') indice = (indice + 1) % abas.length;
    else if (tecla === 'Home') indice = 0;
    else indice = abas.length - 1;
    const dado = abas[indice].getAttribute('data-conta');
    if (dado === 'resumo') controlador.selecionar(null);
    else if (typeof dado === 'string' && /^[1-4]$/.test(dado)) controlador.selecionar(Number(dado));
    focar(acharAba(tela, dado));
    if (typeof evento.preventDefault === 'function') evento.preventDefault();
  }

  function acharEntrada(raiz) {
    const pilha = [raiz];
    while (pilha.length) {
      const no = pilha.shift();
      if (!no || typeof no !== 'object') continue;
      if (no.tagName === 'INPUT' && no.getAttribute && no.getAttribute('id') === 'codigo') return no;
      for (const filho of no.childNodes || []) pilha.push(filho);
    }
    return null;
  }

  function iniciarNaPagina(win, doc, opcoes) {
    win = win || (typeof window !== 'undefined' ? window : null);
    doc = doc || (typeof document !== 'undefined' ? document : null);
    if (!win || !doc) return null;
    const tela = doc.getElementById('tela');
    if (!tela) return null;
    const anuncio = doc.getElementById('anuncio');
    let ultimoAnuncio = '';
    let vistaAnterior = null;

    function chaveDaVista(arvore) {
      const attrs = (arvore && arvore.attrs) || {};
      if (attrs['data-estado'] !== 'contas') return null;
      return String(attrs['data-vista'] || '') + ':' + String(attrs['data-conta-selecionada'] || '');
    }

    function mostrar(arvore) {
      const focoAnterior = doc.activeElement && contemNo(tela, doc.activeElement)
        ? identidadeDeFoco(doc.activeElement)
        : null;
      const entradaAnterior = acharEntrada(tela);
      if (entradaAnterior && typeof entradaAnterior === 'object' && 'value' in entradaAnterior) {
        entradaAnterior.value = '';
      }
      aplicar(tela, arvore);
      if (focoAnterior) {
        const equivalente = acharPorIdentidade(tela, focoAnterior);
        if (equivalente) focar(equivalente);
      }
      // Só a troca de tela (conta/aba) reposiciona; a atualização periódica
      // mantém a mesma vista e não mexe na rolagem.
      const vista = chaveDaVista(arvore);
      if (vista !== null && vista !== vistaAnterior) rolarParaTopo(win);
      vistaAnterior = vista;
      const texto = (arvore && arvore.attrs && arvore.attrs['data-anuncio']) || '';
      if (anuncio && texto && texto !== ultimoAnuncio) {
        ultimoAnuncio = texto;
        anuncio.textContent = texto;
      }
    }

    const ler = typeof win.fetchSnapshot === 'function' ? win.fetchSnapshot : null;
    const clienteInjetado = opcoes && opcoes.cliente ? opcoes.cliente : null;
    const temCliente = !!clienteInjetado ||
      (!ler && win.MobileClient && typeof win.MobileClient.criarCliente === 'function');

    if (!ler && !temCliente) {
      // Sem cliente assinado: tela de pareamento apenas visual (sem login).
      mostrar(renderPareamento());
      return null;
    }

    if (ler) {
      const controlador = iniciarAtualizacao({
        janela: win,
        documento: doc,
        ler: function () { return win.fetchSnapshot(); },
        mostrar: mostrar
      });
      tela.addEventListener('click', function (evento) {
        if (tratarAcaoDeContas(controlador, tela, evento)) return;
        const alvo = evento.target;
        if (alvo && typeof alvo.closest === 'function' && alvo.closest('[data-acao="tentar"]')) controlador.tentar();
        else if (acaoDoAlvo(alvo) === 'tentar') controlador.tentar();
      });
      tela.addEventListener('keydown', function (evento) {
        tratarTeclaDeAbas(controlador, tela, evento);
      });
      controlador.iniciar();
      return controlador;
    }

    // ---- cliente assinado: pareamento + leitura ----
    const cliente = clienteInjetado || win.MobileClient.criarCliente({
      janela: win,
      global: win,
      origem: win.location && win.location.origin
    });
    const botaoDesparear = doc.getElementById('desparear');
    let controlador = null;
    let controladorEspera = null;
    let timerAprovado = null;
    let emPareamento = false;
    let verificandoAgora = false;
    let geracaoPareamento = 0;
    let fluxoPronto = false;
    let ativoCliente = true;

    function mostrarDesparear(visivel) {
      if (!botaoDesparear) return;
      botaoDesparear.hidden = !visivel;
      if (visivel) {
        if (typeof botaoDesparear.removeAttribute === 'function') botaoDesparear.removeAttribute('hidden');
      } else if (typeof botaoDesparear.setAttribute === 'function') {
        botaoDesparear.setAttribute('hidden', '');
      }
    }

    function mostrarCodigo(erro) {
      mostrar(renderPareamento({ passo: 'codigo', erro: erro || null }));
    }

    function mostrarAguardando(impressao) {
      mostrar(renderPareamento({ passo: 'aguardando', impressao: impressao }));
    }

    function mostrarNegado(motivo) {
      geracaoPareamento++;
      emPareamento = false;
      verificandoAgora = false;
      cancelarEspera();
      if (timerAprovado) { clearTimeout(timerAprovado); timerAprovado = null; }
      mostrar(renderPareamento({ passo: 'negado', motivo: motivo }));
    }

    function mostrarAprovado() {
      if (timerAprovado || controlador) return;
      mostrar(renderPareamento({ passo: 'aprovado' }));
      mostrarDesparear(true);
      timerAprovado = setTimeout(function () {
        timerAprovado = null;
        if (!controlador) iniciarLeitura();
      }, 900);
    }

    function arvoreDeErro(erro, agoraLocal) {
      const codigo = erro && erro.code;
      if (codigo === 'nao-autorizado' || codigo === 'nao-pareado') {
        return renderPareamento({ passo: 'negado', motivo: 'expirado' });
      }
      if (codigo === 'limite') return renderFalha('Muitas tentativas', 'Aguarde um pouco antes de tentar de novo.');
      if (codigo === 'origem') return renderFalha('Endereço não permitido', 'Abra o app pelo endereço HTTPS do PC.');
      if (codigo === 'resposta' || codigo === 'formato' || codigo === 'chave') {
        return renderFalha('Resposta inválida', 'O PC respondeu de um jeito inesperado. Tente de novo.');
      }
      return render(null, agoraLocal);
    }

    function iniciarLeitura() {
      if (controlador) {
        controlador.parar();
        controlador = null;
      }
      mostrarDesparear(true);
      const novo = iniciarAtualizacao({
        janela: win,
        documento: doc,
        ler: function () { return cliente.lerSnapshot(); },
        mostrar: mostrar,
        renderErro: arvoreDeErro,
        aoErro: function (erro) {
          const codigo = erro && erro.code;
          if (codigo !== 'nao-autorizado' && codigo !== 'nao-pareado') return;
          if (controlador) {
            controlador.parar();
            controlador = null;
          }
          if (timerAprovado) { clearTimeout(timerAprovado); timerAprovado = null; }
          mostrarDesparear(false);
          mostrarNegado('expirado');
        }
      });
      controlador = novo;
      novo.iniciar();
    }

    function cancelarEspera() {
      if (controladorEspera && typeof controladorEspera.abort === 'function') {
        try { controladorEspera.abort(); } catch (erro) { /* ignora */ }
      }
    }

    function limparPendente() {
      if (!cliente || typeof cliente.cancelarPareamento !== 'function') return Promise.resolve();
      try {
        const pendente = cliente.cancelarPareamento();
        return pendente && typeof pendente.then === 'function' ? pendente : Promise.resolve();
      } catch (erro) {
        return Promise.resolve();
      }
    }

    // Volta ao passo inicial do pareamento sem guardar o código digitado.
    function reiniciarPareamento() {
      const estavaPareando = emPareamento;
      geracaoPareamento++;
      emPareamento = false;
      verificandoAgora = false;
      cancelarEspera();
      if (estavaPareando) limparPendente();
      if (timerAprovado) { clearTimeout(timerAprovado); timerAprovado = null; }
      if (controlador) {
        controlador.parar();
        controlador = null;
      }
      mostrarDesparear(false);
      if (anuncio) anuncio.textContent = '';
      ultimoAnuncio = '';
      mostrar(renderPareamento({ passo: 'codigo', erro: null }));
    }

    function ocultarPareamento() {
      cancelarEspera();
      if (timerAprovado) { clearTimeout(timerAprovado); timerAprovado = null; }
      if (anuncio) anuncio.textContent = '';
      ultimoAnuncio = '';
      if (!controlador) reiniciarPareamento();
    }

    function aoMudarVisibilidadeCliente() {
      if (!ativoCliente) return;
      if (doc.hidden === true || doc.visibilityState === 'hidden') ocultarPareamento();
    }

    function aoPageHideCliente() {
      if (!ativoCliente) return;
      ocultarPareamento();
    }

    function aoPageShowCliente() {
      if (!ativoCliente || !fluxoPronto) return;
      if (controlador) return;
      if (cliente && typeof cliente.pareado === 'function' && cliente.pareado()) {
        iniciarLeitura();
        return;
      }
      if (tela.getAttribute('data-estado') !== 'pareamento' ||
          tela.getAttribute('data-passo') !== 'codigo') {
        reiniciarPareamento();
      }
    }

    async function parear(codigo) {
      if (emPareamento) return;
      emPareamento = true;
      const minhaGeracao = geracaoPareamento;
      cancelarEspera();
      if (typeof AbortController === 'function') controladorEspera = new AbortController();
      const sinal = controladorEspera ? controladorEspera.signal : null;
      try {
        const inicio = await cliente.criarPareamento(codigo, {
          aoGerarChave: function (info) {
            if (minhaGeracao !== geracaoPareamento) return;
            if (sinal && sinal.aborted) return;
            mostrarAguardando(info && info.impressao);
          }
        });
        if (minhaGeracao !== geracaoPareamento) {
          await limparPendente();
          return;
        }
        if (sinal && sinal.aborted) {
          try { await cliente.desparear(); } catch (erro) { /* ignora */ }
          mostrarNegado('cancelado');
          return;
        }
        mostrarAguardando(inicio && inicio.impressao);
        const resultado = await cliente.aguardarAprovacao({ sinal: sinal });
        if (minhaGeracao !== geracaoPareamento) {
          await limparPendente();
          return;
        }
        if (resultado && resultado.estado === 'aprovado') {
          mostrarAprovado();
        } else if (resultado && resultado.estado === 'cancelado') {
          mostrarNegado('cancelado');
        } else if (resultado && resultado.estado === 'expirado') {
          mostrarNegado('expirado');
        } else if (resultado && resultado.estado === 'erro') {
          mostrarNegado(resultado.code === 'origem' ? 'origem' : 'expirado');
        } else {
          mostrarCodigo('nao-pareado');
        }
      } catch (erro) {
        if (minhaGeracao !== geracaoPareamento) return;
        const codigo = erro && erro.code;
        if (sinal && sinal.aborted && (codigo === 'nao-autorizado' || codigo === 'rede')) {
          mostrarNegado('cancelado');
        } else if (codigo && Object.prototype.hasOwnProperty.call(ERROS_PAREAMENTO, codigo)) {
          mostrarCodigo(codigo);
        } else {
          mostrarCodigo('resposta');
        }
      } finally {
        if (minhaGeracao === geracaoPareamento) emPareamento = false;
      }
    }

    async function verificarAprovacaoAgora() {
      if (verificandoAgora) return;
      verificandoAgora = true;
      const minhaGeracao = geracaoPareamento;
      try {
        const resultado = await cliente.verificarAprovacao();
        if (minhaGeracao !== geracaoPareamento) return;
        if (resultado && resultado.estado === 'aprovado') {
          mostrarAprovado();
          cancelarEspera();
        }
      } catch (erro) {
        /* a espera automática continua */
      } finally {
        if (minhaGeracao === geracaoPareamento) verificandoAgora = false;
      }
    }

    async function desparearAparelho() {
      const minhaGeracao = ++geracaoPareamento;
      emPareamento = false;
      verificandoAgora = false;
      cancelarEspera();
      if (timerAprovado) { clearTimeout(timerAprovado); timerAprovado = null; }
      if (controlador) {
        controlador.parar();
        controlador = null;
      }
      try { await cliente.desparear(); } catch (erro) { /* ignora */ }
      if (minhaGeracao !== geracaoPareamento) return;
      mostrarDesparear(false);
      mostrarNegado('despareado');
    }

    function aoClicar(evento) {
      if (tratarAcaoDeContas(controlador, tela, evento)) return;
      const acao = acaoDoAlvo(evento && evento.target);
      if (!acao) return;
      if (acao === 'parear') {
        const entrada = acharEntrada(tela);
        const codigo = entrada && typeof entrada.value === 'string' ? entrada.value.trim() : '';
        if (entrada && typeof entrada === 'object' && 'value' in entrada) entrada.value = '';
        parear(codigo);
      } else if (acao === 'cancelar') {
        cancelarEspera();
      } else if (acao === 'japrovei') {
        verificarAprovacaoAgora();
      } else if (acao === 'continuar') {
        if (timerAprovado) { clearTimeout(timerAprovado); timerAprovado = null; }
        iniciarLeitura();
      } else if (acao === 'novo') {
        geracaoPareamento++;
        emPareamento = false;
        verificandoAgora = false;
        mostrarCodigo(null);
      } else if (acao === 'tentar') {
        if (controlador) controlador.tentar();
      } else if (acao === 'desparear') {
        desparearAparelho();
      }
    }

    tela.addEventListener('click', aoClicar);
    tela.addEventListener('keydown', function (evento) {
      tratarTeclaDeAbas(controlador, tela, evento);
    });
    doc.addEventListener('visibilitychange', aoMudarVisibilidadeCliente);
    win.addEventListener('pagehide', aoPageHideCliente);
    win.addEventListener('pageshow', aoPageShowCliente);
    if (botaoDesparear && typeof botaoDesparear.addEventListener === 'function') {
      botaoDesparear.addEventListener('click', aoClicar);
    }
    mostrarDesparear(false);

    async function iniciarFluxo() {
      const minhaGeracao = geracaoPareamento;
      let pareado = false;
      try { pareado = await cliente.iniciar(); } catch (erro) { pareado = false; }
      fluxoPronto = true;
      if (minhaGeracao !== geracaoPareamento) {
        if (pareado) iniciarLeitura();
        return pareado;
      }
      if (pareado) {
        iniciarLeitura();
      } else {
        mostrarCodigo(null);
      }
      return pareado;
    }

    const pronto = iniciarFluxo();
    return {
      cliente: cliente,
      pronto: pronto,
      parar: function () {
        ativoCliente = false;
        cancelarEspera();
        if (timerAprovado) { clearTimeout(timerAprovado); timerAprovado = null; }
        if (controlador) { controlador.parar(); controlador = null; }
        doc.removeEventListener('visibilitychange', aoMudarVisibilidadeCliente);
        win.removeEventListener('pagehide', aoPageHideCliente);
        win.removeEventListener('pageshow', aoPageShowCliente);
        const entrada = acharEntrada(tela);
        if (entrada && typeof entrada === 'object' && 'value' in entrada) entrada.value = '';
      }
    };
  }

  return {
    LIMITE_MS: LIMITE_MS,
    INTERVALO_MS: INTERVALO_MS,
    render: render,
    renderCarregando: renderCarregando,
    renderPareamento: renderPareamento,
    aplicar: aplicar,
    iniciarAtualizacao: iniciarAtualizacao,
    iniciarNaPagina: iniciarNaPagina
  };
});

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  (function () {
    function arrancar() {
      if (window.MobileApp && typeof window.MobileApp.iniciarNaPagina === 'function') {
        window.MobileApp.iniciarNaPagina(window, document);
      }
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', arrancar);
    else arrancar();
  })();
}
