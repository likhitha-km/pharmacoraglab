/**
 * India regulatory safety actions — curated summaries of public notices.
 * CDSCO/PvPI do not offer a machine-readable feed, so these entries are kept
 * by hand. Only actions confirmed in public records are listed; where the exact
 * day is not certain only the month/year is given. Each entry links to the
 * official site where the notification can be checked. Organisations can add
 * their own regulatory documents through Data → Documents.
 */
const CDSCO = 'https://cdsco.gov.in/opencms/opencms/en/Home/';
const PVPI = 'https://www.ipc.gov.in/';
const WHO_ALERTS = 'https://www.who.int/teams/regulation-prequalification/incidents-and-SF/full-list-of-who-medical-product-alerts';

export const INDIA_REGULATORY = [
  {
    id: 'IN-2011-NIMESULIDE-PAED', authority: 'Ministry of Health & Family Welfare (CDSCO)', action: 'Prohibition',
    date: '2011-02', drugs: ['nimesulide'], events: ['HEPATIC FAILURE', 'HEPATOTOXICITY', 'LIVER INJURY'], populations: ['children'],
    title: 'Nimesulide formulations prohibited for use in children below 12 years',
    text: 'The Government of India prohibited the manufacture and sale of nimesulide formulations for paediatric use in children below 12 years of age under Section 26A of the Drugs and Cosmetics Act, 1940. The action followed concerns about serious liver toxicity, including hepatic failure, associated with nimesulide.',
    url: CDSCO,
  },
  {
    id: 'IN-2025-NIMESULIDE-100MG', authority: 'Ministry of Health & Family Welfare (CDSCO)', action: 'Prohibition',
    date: '2025-12', drugs: ['nimesulide'], events: ['HEPATIC FAILURE', 'HEPATOTOXICITY', 'DRUG-INDUCED LIVER INJURY'], populations: [],
    title: 'Immediate-release oral nimesulide above 100 mg prohibited',
    text: 'In December 2025 the Ministry of Health & Family Welfare prohibited the manufacture, sale and distribution of all immediate-release oral formulations containing nimesulide above 100 mg, under Section 26A of the Drugs and Cosmetics Act, 1940, after consulting the Drugs Technical Advisory Board. The notification states such products are likely to involve risk to human beings and that safer alternatives are available; liver toxicity was the principal concern reported. Formulations of 100 mg or less, and non-oral forms, were not covered by this notification.',
    url: CDSCO,
  },
  {
    id: 'IN-2013-PIOGLITAZONE', authority: 'Ministry of Health & Family Welfare (CDSCO)', action: 'Suspension, then conditional reinstatement',
    date: '2013-07', drugs: ['pioglitazone'], events: ['BLADDER CANCER', 'BLADDER NEOPLASM'], populations: [],
    title: 'Pioglitazone suspension revoked with bladder cancer warning conditions',
    text: 'In June 2013 the Government of India suspended the manufacture and sale of pioglitazone. In July 2013 the suspension was revoked subject to conditions: a prominent boxed warning about the risk of urinary bladder cancer, advice that pioglitazone should not be used as first-line therapy, and that it should not be used in patients with active bladder cancer or a history of bladder cancer, or with uninvestigated haematuria.',
    url: CDSCO,
  },
  {
    id: 'IN-2010-ROSIGLITAZONE', authority: 'Ministry of Health & Family Welfare (CDSCO)', action: 'Suspension',
    date: '2010-11', drugs: ['rosiglitazone'], events: ['MYOCARDIAL INFARCTION', 'CARDIAC FAILURE'], populations: [],
    title: 'Rosiglitazone suspended in India over cardiovascular risk',
    text: 'In 2010 the Government of India suspended the manufacture and sale of rosiglitazone and its formulations, following international regulatory concerns about an increased risk of cardiovascular events such as myocardial infarction and heart failure.',
    url: CDSCO,
  },
  {
    id: 'IN-2011-SIBUTRAMINE', authority: 'Ministry of Health & Family Welfare (CDSCO)', action: 'Prohibition',
    date: '2011-02', drugs: ['sibutramine', 'rimonabant'], events: ['MYOCARDIAL INFARCTION', 'CEREBROVASCULAR ACCIDENT', 'SUICIDAL IDEATION', 'DEPRESSION'], populations: [],
    title: 'Sibutramine and rimonabant prohibited',
    text: 'In 2011 India prohibited sibutramine, an anti-obesity medicine, following evidence of increased risk of non-fatal heart attack and stroke in patients with cardiovascular disease, and rimonabant, following psychiatric adverse effects including depression and suicidal thoughts.',
    url: CDSCO,
  },
  {
    id: 'IN-2011-PPA', authority: 'Ministry of Health & Family Welfare (CDSCO)', action: 'Prohibition',
    date: '2011-02', drugs: ['phenylpropanolamine'], events: ['HAEMORRHAGIC STROKE', 'CEREBRAL HAEMORRHAGE'], populations: ['women'],
    title: 'Phenylpropanolamine prohibited over haemorrhagic stroke risk',
    text: 'In 2011 India prohibited phenylpropanolamine, previously used in cold and cough combinations and as an appetite suppressant, because of an increased risk of haemorrhagic stroke, observed particularly in women.',
    url: CDSCO,
  },
  {
    id: 'IN-2011-GATIFLOXACIN', authority: 'Ministry of Health & Family Welfare (CDSCO)', action: 'Prohibition',
    date: '2011-03', drugs: ['gatifloxacin'], events: ['HYPOGLYCAEMIA', 'HYPERGLYCAEMIA', 'BLOOD GLUCOSE ABNORMAL'], populations: [],
    title: 'Systemic gatifloxacin prohibited over blood sugar disturbances',
    text: 'In March 2011 India prohibited formulations of gatifloxacin for systemic use because of the risk of serious disturbances of blood glucose (both low and high blood sugar). Eye-drop formulations were not part of this prohibition.',
    url: CDSCO,
  },
  {
    id: 'IN-2011-TEGASEROD', authority: 'Ministry of Health & Family Welfare (CDSCO)', action: 'Prohibition',
    date: '2011-03', drugs: ['tegaserod'], events: ['MYOCARDIAL INFARCTION', 'CEREBROVASCULAR ACCIDENT'], populations: [],
    title: 'Tegaserod prohibited over cardiovascular events',
    text: 'In March 2011 India prohibited tegaserod and its formulations following reports of serious cardiovascular ischaemic events, including heart attack and stroke.',
    url: CDSCO,
  },
  {
    id: 'IN-2011-LETROZOLE', authority: 'Drugs Controller General of India', action: 'Restriction of use',
    date: '2011-10', drugs: ['letrozole'], events: ['CONGENITAL ANOMALY'], populations: ['pregnancy'],
    title: 'Letrozole use for inducing ovulation prohibited',
    text: 'In October 2011 the Drugs Controller General of India directed that letrozole must not be used for inducing ovulation in infertility treatment, an unapproved use, because of concerns about possible harm to the unborn child. Its approved use in breast cancer was unaffected.',
    url: CDSCO,
  },
  {
    id: 'IN-2013-DEXTROPROPOXYPHENE', authority: 'Ministry of Health & Family Welfare (CDSCO)', action: 'Prohibition',
    date: '2013-05', drugs: ['propoxyphene', 'dextropropoxyphene'], events: ['ARRHYTHMIA', 'CARDIAC ARREST', 'ELECTROCARDIOGRAM QT PROLONGED'], populations: [],
    title: 'Dextropropoxyphene prohibited over heart rhythm toxicity',
    text: 'In 2013 India prohibited dextropropoxyphene and its formulations for human use because of the risk of serious heart rhythm disturbances, including at therapeutic doses, following similar withdrawals in other countries.',
    url: CDSCO,
  },
  {
    id: 'IN-2014-ANALGIN', authority: 'Ministry of Health & Family Welfare (CDSCO)', action: 'Suspension, then conditional reinstatement',
    date: '2014-02', drugs: ['metamizole', 'dipyrone', 'analgin'], events: ['AGRANULOCYTOSIS', 'NEUTROPENIA'], populations: [],
    title: 'Analgin (metamizole) reinstated with restricted indications',
    text: 'Analgin (metamizole) was suspended in India in 2013 over the risk of agranulocytosis (a severe drop in white blood cells). The suspension was revoked in 2014 with conditions restricting its use to severe pain or fever not responding to other medicines, with appropriate label warnings.',
    url: CDSCO,
  },
  {
    id: 'IN-PVPI-CARBAMAZEPINE', authority: 'Pharmacovigilance Programme of India (PvPI) / CDSCO', action: 'Label change recommendation',
    date: null, drugs: ['carbamazepine'], events: ['STEVENS-JOHNSON SYNDROME', 'TOXIC EPIDERMAL NECROLYSIS'], populations: [],
    title: 'Carbamazepine label to carry SJS/TEN warning (PvPI recommendation)',
    text: 'Based on Indian adverse reaction reports, the Pharmacovigilance Programme of India recommended, and CDSCO directed, that prescribing information for carbamazepine include the risk of Stevens-Johnson syndrome and toxic epidermal necrolysis. The association of these reactions with the HLA-B*1502 allele, which is found in some South and East Asian populations, is noted in international labelling.',
    url: PVPI,
  },
  {
    id: 'IN-2023-CPM-PE-CHILDREN', authority: 'Central Drugs Standard Control Organisation', action: 'Label restriction',
    date: '2023-12', drugs: ['chlorpheniramine', 'phenylephrine'], events: ['OFF LABEL USE', 'PRODUCT USE IN UNAPPROVED AGE GROUP'], populations: ['children'],
    title: 'Chlorpheniramine + phenylephrine cold medicines not to be used in children under 4',
    text: 'In December 2023 CDSCO directed manufacturers of the fixed-dose combination of chlorpheniramine maleate and phenylephrine to label their products with a warning that the combination should not be used in children below four years of age.',
    url: CDSCO,
  },
  {
    id: 'WHO-2022-DEG-GAMBIA', authority: 'World Health Organization (Medical Product Alert)', action: 'Contamination alert',
    date: '2022-10', drugs: ['promethazine', 'dextromethorphan', 'chlorpheniramine'], events: ['ACUTE KIDNEY INJURY', 'TOXICITY TO VARIOUS AGENTS', 'PRODUCT CONTAMINATION'], populations: ['children'],
    title: 'WHO alert: contaminated Indian-made cough syrups linked to child deaths in The Gambia',
    text: 'In October 2022 the World Health Organization issued a medical product alert for four cough and cold syrups made by an Indian manufacturer, after laboratory testing found unacceptable amounts of diethylene glycol and ethylene glycol. The products were linked to acute kidney injury and deaths of children in The Gambia. A further alert in January 2023 concerned syrups linked to child deaths in Uzbekistan. India subsequently required testing of cough syrups before export.',
    url: WHO_ALERTS,
  },
  {
    id: 'IN-2025-COUGH-SYRUP-CHILDREN', authority: 'Directorate General of Health Services', action: 'Advisory',
    date: '2025-10', drugs: ['dextromethorphan', 'chlorpheniramine', 'phenylephrine'], events: ['ACUTE KIDNEY INJURY', 'PRODUCT CONTAMINATION', 'DEATH'], populations: ['children'],
    title: 'Advisory: cough and cold medicines should not be given to children under 2',
    text: 'In October 2025, following deaths of children in Madhya Pradesh linked to a cough syrup found to contain diethylene glycol, the Directorate General of Health Services advised that cough and cold medicines should not be prescribed or dispensed to children under two years of age and are generally not recommended for children under five. The World Health Organization subsequently issued a medical product alert for the contaminated syrups.',
    url: WHO_ALERTS,
  },
  {
    id: 'IN-2016-FDC-344', authority: 'Ministry of Health & Family Welfare (CDSCO)', action: 'Prohibition',
    date: '2016-03', drugs: ['codeine', 'chlorpheniramine', 'phenylephrine'], events: [], populations: [],
    title: '344 fixed-dose combinations prohibited as lacking therapeutic justification',
    text: 'In March 2016 the Government of India prohibited 344 fixed-dose combinations, including many cough and cold and analgesic combinations, after an expert committee concluded they lacked therapeutic justification and might involve risk to patients. After litigation, many of these were re-examined, and in September 2018 a final notification prohibited 328 fixed-dose combinations.',
    url: CDSCO,
  },
  {
    id: 'IN-2024-FDC-156', authority: 'Ministry of Health & Family Welfare (CDSCO)', action: 'Prohibition',
    date: '2024-08', drugs: ['acetaminophen', 'aceclofenac', 'mefenamic acid', 'cetirizine', 'levocetirizine', 'phenylephrine', 'tramadol'], events: [], populations: [],
    title: '156 fixed-dose combinations prohibited',
    text: 'In August 2024 the Government of India prohibited 156 fixed-dose combinations, including several analgesic, anti-allergy and cold combinations, on the advice of an expert committee and the Drugs Technical Advisory Board that the combinations lacked therapeutic justification and were likely to involve risk to people.',
    url: CDSCO,
  },
];
