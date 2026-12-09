// Ours, not adapted: more names for the six lists invented for Zyx Maps (../names.ts), for random worlds only
// (issue #6). Those lists stand in for the name bases not shipped (elves, dwarves, High Valyrian…) and must name
// hundreds of towns, which their 30 names cannot do without repeats. Invented for Zyx Maps; the lists in
// ../names.ts are kept as they are, so maps that are not random worlds keep their names.
export const MORE_NAMES: Record<string, string[]> = {
  aurelic: [
    "albavera", "amarosa", "avellino", "belcastra", "berenice", "brunella", "calvaro", "camporel", "caravel", "castelmar",
    "celandra", "cerulea", "corvino", "dalmora", "delvasca", "dorsenna", "elvarra", "esperone", "falcone", "felicera",
    "fontara", "gelsomar", "giuvanna", "graziola", "illaria", "isolde", "lavanza", "lemora", "lorenzana", "lucastra",
    "maravel", "marenza", "mirandel", "montalva", "morvella", "nerezza", "novella", "olivenza", "orsolina", "pallanza",
    "pellegra", "perugal", "portavel", "quintara", "ravella", "rosmarin", "sabella", "salvara", "santoro", "serravalle",
    "silvaneta", "solmara", "talvezza", "terravel", "torrena", "umbrecca", "valdora", "valsenna", "vellanto", "verdemar",
    "vescara", "vitorra", "zaffira", "zanella", "aurenzo", "bellanor", "corsenna", "fiorenza", "lucarno", "ostrella"
  ],
  northern: [
    "aldvik", "arnholm", "asgrund", "baldsund", "bergvald", "bjarnstad", "brekkavik", "dalsvik", "dovrund", "eldholm",
    "eskefjord", "falkstad", "fenrund", "fjallheim", "frostvik", "gardsund", "geirvald", "gnupstad", "grimholt", "gunnvik",
    "hafnar", "hallvik", "harstad", "hedmark", "hrafnholm", "hvalsund", "isfjall", "jarnvik", "jokulstad", "kaldholm",
    "karlsvik", "kjellstad", "kolbrun", "korsvald", "langholm", "leirvik", "ljosund", "lundvald", "mjolheim", "myrstad",
    "nordheim", "nyvald", "oddholm", "orrestad", "ravnheim", "reykvald", "runholt", "saltvik", "sigvald", "skarholm",
    "skjoldheim", "snaevik", "solvald", "steinholt", "stormvik", "sundheim", "svartholm", "thorsvik", "tindstad", "torvald",
    "ulfheim", "vagstad", "valholt", "vargsund", "vestvik", "vidholm", "vindheim", "ymsvald", "brimholt", "grjotvik"
  ],
  steppe: [
    "agatai", "akkhan", "altankul", "arigbai", "baigal", "barkhut", "bekhtur", "bolortai", "borjigai", "buyankhan",
    "chaghan", "chinbai", "dalankhul", "dorgotai", "erdenkul", "ergetai", "ganbator", "gerelkhan", "gurvantai", "ikhkhan",
    "jalaitai", "jebekul", "kartai", "kerulen", "khadantai", "khasbai", "khubetai", "kuchlai", "mandakh", "mongkhur",
    "naimantai", "noyankul", "olkhotai", "onggul", "ordakhan", "qarasu", "qutlai", "sartaqai", "sechenkhan", "selenkul",
    "shirgai", "sukhantai", "tabun", "tamirkhan", "temegai", "toghrul", "toliqai", "tumentai", "turgen", "ulaankhan",
    "urtai", "uyankul", "yesentai", "zamkhan", "zorigai", "bayartai", "dzhungai", "irgizkhan", "kokotai", "zhanabai",
    "altai", "borokhul", "erkhetai", "gobikhan", "jirgal", "khulantai", "mergul", "tsaganai", "khermes", "nogaitai"
  ],
  isles: [
    "aolani", "ahuiki", "alamea", "anuhea", "awakea", "haleiwa", "hanakai", "haulani", "hekona", "hiilani",
    "hoaloha", "hokuala", "honoka", "iolana", "kahakai", "kaiona", "kalehua", "kamaile", "kanoa", "kapono",
    "kauwela", "keahi", "kealoha", "kehaulu", "kiele", "koahi", "kolohe", "lanakila", "leilani", "lokelani",
    "luana", "mahina", "makani", "malia", "manuia", "maunaka", "moanui", "naupaka", "noelani", "nohili",
    "ohana", "okalani", "olinoa", "palakai", "pilialoha", "poakai", "pualani", "puhia", "ulani", "uluwehi",
    "waiola", "wailani", "waimoe", "akahai", "hauoli", "honokai", "kahiko", "kalamoa", "kepola", "lahaina",
    "mahealani", "nakoa", "olapa", "paewai", "teaona", "toaroa", "vaitoa", "motuiti", "rangahua", "tauroa"
  ],
  desert: [
    "abarqah", "alzahra", "amarzan", "anbasir", "aqraban", "ashqal", "badrun", "bahamar", "barqazir", "dahran",
    "dimashar", "faraqah", "fazrun", "ghadamir", "ghazalim", "habbaniq", "hadramir", "hijazan", "jabrin", "jalamir",
    "jawharah", "kafrazan", "karmazah", "khaybar", "khazrun", "luqmar", "madain", "mahsarah", "marzuq", "mazarin",
    "mishqal", "munawar", "naqrah", "nasirun", "nizwar", "qadarim", "qalbun", "qasbah", "qatrun", "qudsar",
    "rabadan", "rashqal", "rimalah", "rubaiq", "sabkhar", "safranah", "sahmar", "samirah", "sarbun", "sharqiyah",
    "shibam", "suhaylah", "tabarzah", "tadmir", "tahrun", "tayyiq", "ubairah", "uqbarah", "wadirah", "warzan",
    "yabrinah", "yanbuq", "zabidan", "zafarah", "zahrabad", "zaqrun", "zarqawir", "ziyadah", "zubarah", "azraqan"
  ],
  sylvan: [
    "aberwyn", "afonwen", "aldermere", "ashvale", "bannoch", "bedwyn", "bracken", "brynhallow", "caerlyn", "carreg",
    "cellidor", "cwmwen", "darrowmere", "deverin", "dinwen", "druimor", "elderwyn", "elowen", "eskdale", "faerwen",
    "fernhollow", "ffynnon", "galwen", "glenmora", "gwenllian", "hafren", "hollin", "ilarwen", "kellwyn", "kerrow",
    "lanwyth", "lindhallow", "lismora", "llyndar", "lorwen", "maelor", "meadowyn", "merewyn", "mistlefen", "morwen",
    "nantlle", "nethermoor", "nimwen", "oakenmere", "orwen", "penwyn", "rhydwen", "rowanmere", "seren", "silvermere",
    "sorrowen", "tallowmere", "tarnwen", "thistlewyn", "tirwen", "trefal", "trewyn", "valwen", "willowmere", "wynnfal",
    "yewhallow", "aelwen", "briallen", "celyn", "dwynwen", "eirlys", "gwernant", "heulwen", "llanwen", "myfanwy"
  ]
};
