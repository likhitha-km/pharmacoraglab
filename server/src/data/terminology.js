/**
 * Reference terminology used to understand questions.
 * - INDIAN_BRANDS: common Indian brand names → active ingredient(s). Used before
 *   the public US drug dictionary (RxNorm), which does not know most Indian brands.
 * - EVENT_GROUPS: plain-language event phrases → reported reaction terms as they
 *   appear in the FDA adverse event reporting system (British spelling, upper case).
 * - IMPORTANT_EVENTS: medically important reactions that always warrant attention.
 * These lists are starting points; every term is validated against what is
 * actually reported for the drug before it is used.
 */

export const INDIAN_BRANDS = {
  crocin: ['acetaminophen'], dolo: ['acetaminophen'], calpol: ['acetaminophen'], metacin: ['acetaminophen'],
  combiflam: ['ibuprofen', 'acetaminophen'], brufen: ['ibuprofen'],
  glycomet: ['metformin'], gluconorm: ['metformin'], obimet: ['metformin'],
  augmentin: ['amoxicillin', 'clavulanate'], mox: ['amoxicillin'], novamox: ['amoxicillin'],
  tegretol: ['carbamazepine'], mazetol: ['carbamazepine'], zen: ['carbamazepine'],
  nise: ['nimesulide'], nimulid: ['nimesulide'], nimek: ['nimesulide'],
  ecosprin: ['aspirin'], disprin: ['aspirin'],
  thyronorm: ['levothyroxine'], eltroxin: ['levothyroxine'],
  telma: ['telmisartan'], amlokind: ['amlodipine'], amlong: ['amlodipine'], stamlo: ['amlodipine'],
  atorva: ['atorvastatin'], lipitor: ['atorvastatin'], rozavel: ['rosuvastatin'], rosuvas: ['rosuvastatin'],
  azee: ['azithromycin'], azithral: ['azithromycin'],
  ciplox: ['ciprofloxacin'], cifran: ['ciprofloxacin'], levoflox: ['levofloxacin'], tavanic: ['levofloxacin'],
  pan: ['pantoprazole'], pantocid: ['pantoprazole'], omez: ['omeprazole'], razo: ['rabeprazole'],
  valparin: ['valproic acid'], encorate: ['valproic acid'], epilex: ['valproic acid'],
  eptoin: ['phenytoin'], dilantin: ['phenytoin'], levipil: ['levetiracetam'], keppra: ['levetiracetam'],
  lamitor: ['lamotrigine'], zyloric: ['allopurinol'],
  pioz: ['pioglitazone'], glizid: ['gliclazide'], amaryl: ['glimepiride'], januvia: ['sitagliptin'], istavel: ['sitagliptin'],
  ecosprin_av: ['aspirin', 'atorvastatin'], clopilet: ['clopidogrel'], deplatt: ['clopidogrel'],
  rifampicin: ['rifampin'], rcinex: ['rifampin', 'isoniazid'], akt4: ['rifampin', 'isoniazid', 'pyrazinamide', 'ethambutol'],
  hcqs: ['hydroxychloroquine'], dytor: ['torsemide'], lasix: ['furosemide'], aldactone: ['spironolactone'],
  voveran: ['diclofenac'], volini: ['diclofenac'], zerodol: ['aceclofenac'], hifenac: ['aceclofenac'],
  meftal: ['mefenamic acid'], ultracet: ['tramadol', 'acetaminophen'], 'tramazac': ['tramadol'],
  montair: ['montelukast'], allegra: ['fexofenadine'], cetzine: ['cetirizine'], okacet: ['cetirizine'],
  sinarest: ['acetaminophen', 'phenylephrine', 'chlorpheniramine'], 'd-cold': ['acetaminophen', 'phenylephrine', 'chlorpheniramine'],
  dexona: ['dexamethasone'], wysolone: ['prednisolone'], omnacortil: ['prednisolone'],
  monocef: ['ceftriaxone'], taxim: ['cefotaxime'], zifi: ['cefixime'], taxim_o: ['cefixime'],
  flagyl: ['metronidazole'], metrogyl: ['metronidazole'], norflox: ['norfloxacin'],
};

/** Common spelling differences between Indian/British usage and US dictionaries. */
export const INGREDIENT_ALIASES = {
  paracetamol: 'acetaminophen', rifampicin: 'rifampin', 'sodium valproate': 'valproic acid', valproate: 'valproic acid',
  'divalproex': 'valproic acid', glibenclamide: 'glyburide', salbutamol: 'albuterol', adrenaline: 'epinephrine',
  noradrenaline: 'norepinephrine', frusemide: 'furosemide', lignocaine: 'lidocaine', amoxycillin: 'amoxicillin',
  cyclosporin: 'cyclosporine', ciclosporin: 'cyclosporine', 'co-amoxiclav': 'amoxicillin', mesalazine: 'mesalamine',
  thyroxine: 'levothyroxine', 'levothyroxine sodium': 'levothyroxine', 'metformin hydrochloride': 'metformin',
};

export const EVENT_GROUPS = [
  { key: 'severe skin reactions', words: ['severe skin', 'serious skin', 'cutaneous', 'sjs', 'stevens', 'epidermal necrolysis', 'skin peeling', 'blistering', 'dress', 'scar', 'erythema multiforme'],
    terms: ['STEVENS-JOHNSON SYNDROME', 'TOXIC EPIDERMAL NECROLYSIS', 'DRUG REACTION WITH EOSINOPHILIA AND SYSTEMIC SYMPTOMS', 'ERYTHEMA MULTIFORME', 'ACUTE GENERALISED EXANTHEMATOUS PUSTULOSIS', 'DERMATITIS EXFOLIATIVE', 'SEVERE CUTANEOUS ADVERSE REACTION'] },
  { key: 'rash', words: ['rash', 'itching', 'pruritus', 'hives', 'urticaria'],
    terms: ['RASH', 'RASH PRURITIC', 'RASH MACULO-PAPULAR', 'PRURITUS', 'URTICARIA', 'DERMATITIS ALLERGIC'] },
  { key: 'liver injury', words: ['liver', 'hepat', 'jaundice', 'transaminase', 'dili'],
    terms: ['DRUG-INDUCED LIVER INJURY', 'HEPATOTOXICITY', 'HEPATIC FAILURE', 'ACUTE HEPATIC FAILURE', 'LIVER INJURY', 'HEPATITIS', 'HEPATITIS ACUTE', 'JAUNDICE', 'HEPATIC ENZYME INCREASED', 'TRANSAMINASES INCREASED', 'HEPATOCELLULAR INJURY', 'LIVER DISORDER'] },
  { key: 'allergic reactions', words: ['anaphyla', 'allerg', 'hypersensitivity', 'angioedema', 'swelling of face'],
    terms: ['ANAPHYLACTIC REACTION', 'ANAPHYLACTIC SHOCK', 'ANAPHYLACTOID REACTION', 'HYPERSENSITIVITY', 'ANGIOEDEMA', 'DRUG HYPERSENSITIVITY'] },
  { key: 'kidney injury', words: ['kidney', 'renal', 'nephro', 'creatinine', 'aki'],
    terms: ['ACUTE KIDNEY INJURY', 'RENAL FAILURE', 'RENAL FAILURE ACUTE', 'RENAL IMPAIRMENT', 'NEPHROTOXICITY', 'TUBULOINTERSTITIAL NEPHRITIS', 'BLOOD CREATININE INCREASED'] },
  { key: 'lactic acidosis', words: ['lactic', 'acidosis'], terms: ['LACTIC ACIDOSIS', 'METABOLIC ACIDOSIS'] },
  { key: 'muscle injury', words: ['muscle', 'rhabdo', 'myopathy', 'myalgia', 'cpk', 'myositis'],
    terms: ['RHABDOMYOLYSIS', 'MYOPATHY', 'MYALGIA', 'MYOSITIS', 'BLOOD CREATINE PHOSPHOKINASE INCREASED', 'IMMUNE-MEDIATED MYOSITIS'] },
  { key: 'heart rhythm problems', words: ['qt prolong', 'qtc', 'arrhythm', 'torsade', 'palpitation', 'heart rhythm', 'cardiac arrest', 'sudden death'],
    terms: ['ELECTROCARDIOGRAM QT PROLONGED', 'TORSADE DE POINTES', 'VENTRICULAR TACHYCARDIA', 'VENTRICULAR FIBRILLATION', 'ARRHYTHMIA', 'CARDIAC ARREST', 'SUDDEN DEATH'] },
  { key: 'heart attack and stroke', words: ['heart attack', 'myocardial', 'stroke', 'cerebrovascular', 'infarction'],
    terms: ['MYOCARDIAL INFARCTION', 'ACUTE MYOCARDIAL INFARCTION', 'CEREBROVASCULAR ACCIDENT', 'ISCHAEMIC STROKE', 'HAEMORRHAGIC STROKE'] },
  { key: 'bleeding', words: ['bleed', 'haemorrhage', 'hemorrhage'],
    terms: ['HAEMORRHAGE', 'GASTROINTESTINAL HAEMORRHAGE', 'CEREBRAL HAEMORRHAGE', 'HAEMATOMA', 'EPISTAXIS', 'RECTAL HAEMORRHAGE'] },
  { key: 'low blood cell counts', words: ['agranulocytosis', 'neutropenia', 'blood count', 'aplastic', 'pancytopenia', 'thrombocytopenia', 'platelet'],
    terms: ['AGRANULOCYTOSIS', 'NEUTROPENIA', 'FEBRILE NEUTROPENIA', 'APLASTIC ANAEMIA', 'PANCYTOPENIA', 'THROMBOCYTOPENIA'] },
  { key: 'tendon damage', words: ['tendon', 'tendinitis', 'achilles'], terms: ['TENDON RUPTURE', 'TENDONITIS', 'TENDON DISORDER', 'TENDON PAIN'] },
  { key: 'low blood sugar', words: ['hypoglyc', 'low sugar', 'low blood sugar'], terms: ['HYPOGLYCAEMIA', 'BLOOD GLUCOSE DECREASED', 'HYPOGLYCAEMIC UNCONSCIOUSNESS'] },
  { key: 'seizures', words: ['seizure', 'convuls', 'epilep', 'fits'], terms: ['SEIZURE', 'GENERALISED TONIC-CLONIC SEIZURE', 'STATUS EPILEPTICUS', 'CONVULSION'] },
  { key: 'pancreatitis', words: ['pancrea'], terms: ['PANCREATITIS', 'PANCREATITIS ACUTE', 'LIPASE INCREASED'] },
  { key: 'bladder cancer', words: ['bladder cancer', 'bladder neoplasm', 'urothelial'], terms: ['BLADDER CANCER', 'BLADDER NEOPLASM', 'TRANSITIONAL CELL CARCINOMA'] },
  { key: 'stomach upset', words: ['nausea', 'vomit', 'diarrh', 'gastro', 'abdominal pain', 'stomach'], terms: ['NAUSEA', 'VOMITING', 'DIARRHOEA', 'ABDOMINAL PAIN', 'DYSPEPSIA'] },
  { key: 'birth defects', words: ['birth defect', 'congenital', 'teratogen', 'malformation', 'neural tube', 'pregnan'],
    terms: ['CONGENITAL ANOMALY', 'FOETAL ANTICONVULSANT SYNDROME', 'NEURAL TUBE DEFECT', 'SPINA BIFIDA', 'FOETAL EXPOSURE DURING PREGNANCY', 'MATERNAL EXPOSURE DURING PREGNANCY'] },
  { key: 'gum overgrowth', words: ['gum', 'gingival'], terms: ['GINGIVAL HYPERTROPHY', 'GINGIVAL HYPERPLASIA'] },
  { key: 'suicidal thoughts', words: ['suicid', 'self-harm', 'self harm'], terms: ['SUICIDAL IDEATION', 'SUICIDE ATTEMPT', 'COMPLETED SUICIDE'] },
];

export const IMPORTANT_EVENTS = new Set([
  'STEVENS-JOHNSON SYNDROME', 'TOXIC EPIDERMAL NECROLYSIS', 'DRUG REACTION WITH EOSINOPHILIA AND SYSTEMIC SYMPTOMS',
  'ACUTE GENERALISED EXANTHEMATOUS PUSTULOSIS', 'HEPATIC FAILURE', 'ACUTE HEPATIC FAILURE', 'DRUG-INDUCED LIVER INJURY',
  'ANAPHYLACTIC REACTION', 'ANAPHYLACTIC SHOCK', 'AGRANULOCYTOSIS', 'APLASTIC ANAEMIA', 'PANCYTOPENIA',
  'TORSADE DE POINTES', 'VENTRICULAR FIBRILLATION', 'RHABDOMYOLYSIS', 'ACUTE KIDNEY INJURY', 'LACTIC ACIDOSIS',
  'PANCREATITIS ACUTE', 'CONGENITAL ANOMALY', 'NEURAL TUBE DEFECT', 'STATUS EPILEPTICUS', 'COMPLETED SUICIDE',
]);

export const POPULATIONS = {
  children: { label: 'Children (under 18)', words: ['child', 'children', 'paediatric', 'pediatric', 'infant', 'neonat', 'adolescent', 'kids', 'below 12', 'under 12'] },
  elderly: { label: 'Older adults (65 and over)', words: ['elderly', 'older adult', 'geriatric', 'aged 65', 'over 65', 'senior'] },
  pregnancy: { label: 'Pregnancy', words: ['pregnan', 'foetal', 'fetal', 'maternal', 'lactation', 'breastfeed'] },
  women: { label: 'Women', words: ['women', 'female'] },
  men: { label: 'Men', words: [' men ', 'male'] },
};

export const COUNTRY_NAMES = {
  IN: 'India', US: 'United States', GB: 'United Kingdom', CA: 'Canada', JP: 'Japan', DE: 'Germany', FR: 'France',
  IT: 'Italy', ES: 'Spain', BR: 'Brazil', CN: 'China', AU: 'Australia', NL: 'Netherlands', CH: 'Switzerland',
  KR: 'South Korea', TW: 'Taiwan', SE: 'Sweden', BE: 'Belgium', PL: 'Poland', MX: 'Mexico', AR: 'Argentina',
  ZA: 'South Africa', TR: 'Türkiye', GR: 'Greece', AT: 'Austria', DK: 'Denmark', IE: 'Ireland', PT: 'Portugal',
  CO: 'Colombia', SG: 'Singapore', MY: 'Malaysia', TH: 'Thailand', PK: 'Pakistan', BD: 'Bangladesh', NP: 'Nepal',
  LK: 'Sri Lanka', EG: 'Egypt', SA: 'Saudi Arabia', AE: 'United Arab Emirates', IL: 'Israel', RU: 'Russia', FI: 'Finland', NO: 'Norway',
};

/** Names as used in India/UK, shown first; the US name follows in brackets. */
export const DISPLAY_NAMES = {
  acetaminophen: 'Paracetamol (acetaminophen)', rifampin: 'Rifampicin (rifampin)', 'valproic acid': 'Sodium valproate (valproic acid)',
  glyburide: 'Glibenclamide (glyburide)', albuterol: 'Salbutamol (albuterol)', epinephrine: 'Adrenaline (epinephrine)',
  furosemide: 'Furosemide', lidocaine: 'Lignocaine (lidocaine)', cyclosporine: 'Ciclosporin (cyclosporine)', mesalamine: 'Mesalazine (mesalamine)',
};
export function displayName(name) {
  return String(name || '').split(' + ').map((n) => DISPLAY_NAMES[n.toLowerCase()] || n.replace(/\b([a-z])/g, (m) => m.toUpperCase())).join(' + ');
}
