export type UserLang = 'en' | 'hi';
export type MessageLang = 'en' | 'hi' | 'mixed';
export type ResponseStyle = 'SIMPLE' | 'DETAILED' | 'STEP_BY_STEP';

export interface LegalCitation {
  id: string;
  title: string;
  authority: string;
  documentType: string;
  section: string;
  page: number;
  statusNote: string;
  sourceUrl: string;
  excerpt: string;
  documentId?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  language: MessageLang;
  status?: 'ANSWERED' | 'INSUFFICIENT_EVIDENCE';
  citations?: LegalCitation[];
  limitations?: string;
  timestamp: string;
  feedback?: 'HELPFUL' | 'NOT_HELPFUL' | 'REPORTED';
  saved?: boolean;
}

export interface ChatConversation {
  id: string;
  title: string;
  language: UserLang;
  updatedAt: string;
  pinned?: boolean;
  /** Private document IDs strictly scoped to this single chat conversation */
  documentIds?: string[];
  messages: ChatMessage[];
}

export type MatterStatus =
  | 'NEW'
  | 'PREPARING'
  | 'CONSULTATION'
  | 'IN_PROGRESS'
  | 'RESOLVED'
  | 'ARCHIVED';

export const MATTER_FLOW: MatterStatus[] = [
  'NEW',
  'PREPARING',
  'CONSULTATION',
  'IN_PROGRESS',
  'RESOLVED',
  'ARCHIVED',
];

export const MATTER_STATUS_LABEL: Record<MatterStatus, string> = {
  NEW: 'New',
  PREPARING: 'Preparing',
  CONSULTATION: 'Consultation',
  IN_PROGRESS: 'In Progress',
  RESOLVED: 'Resolved',
  ARCHIVED: 'Archived',
};

export interface UserMatter {
  id: string;
  referenceCode: string;
  title: string;
  category: string;
  status: MatterStatus;
  updatedAt: string;
  description: string;
  checklist: { id: string; label: string; done: boolean }[];
  prepQuestions: string[];
  notes: string;
  documentCount: number;
}

export interface SyntheticDocument {
  id: string;
  fileName: string;
  category: string;
  pages: number;
  language: string;
  status: 'READY' | 'EXTRACTING';
  uploadedAt: string;
  summary: string;
  parties: string[];
  keyDates: { label: string; value: string; page: number }[];
  clauses: { title: string; page: number; note: string }[];
}

export const STARTER_PROMPTS: Record<UserLang, { id: string; label: string; prompt: string }[]> = {
  en: [
    {
      id: 'salary',
      label: 'Unpaid salary rights',
      prompt: 'What are my rights if my employer refuses to pay my earned salary?',
    },
    {
      id: 'consumer',
      label: 'Consumer complaint steps',
      prompt: 'What is the procedure and documents needed for filing a consumer complaint?',
    },
    {
      id: 'civil-criminal',
      label: 'Civil vs. criminal case',
      prompt: 'Explain the difference between a civil dispute and a criminal case in India.',
    },
    {
      id: 'bns-ipc',
      label: 'IPC to BNS transition',
      prompt: 'How do historical IPC provisions relate to the Bharatiya Nyaya Sanhita (BNS)?',
    },
  ],
  hi: [
    {
      id: 'salary',
      label: 'बकाया वेतन के अधिकार',
      prompt: 'यदि मेरा नियोक्ता मेरा अर्जित वेतन नहीं दे रहा है, तो मेरे पास क्या कानूनी विकल्प हैं?',
    },
    {
      id: 'consumer',
      label: 'उपभोक्ता शिकायत प्रक्रिया',
      prompt: 'उपभोक्ता शिकायत दर्ज करने की प्रक्रिया और आवश्यक दस्तावेज़ क्या हैं?',
    },
    {
      id: 'civil-criminal',
      label: 'सिविल बनाम आपराधिक मामला',
      prompt: 'भारत में सिविल विवाद और आपराधिक मामले के बीच मुख्य अंतर सरल भाषा में समझाइए।',
    },
    {
      id: 'bns-ipc',
      label: 'IPC और BNS में बदलाव',
      prompt: 'पुराने IPC प्रावधानों और नए भारतीय न्याय संहिता (BNS) के बीच क्या संबंध है?',
    },
  ],
};

export const INITIAL_MATTERS: UserMatter[] = [
  {
    id: 'mat-demo-1',
    referenceCode: 'USR-DEMO-101',
    title: 'Security Deposit Refund Follow-up (Demo)',
    category: 'Property / Tenancy',
    status: 'PREPARING',
    updatedAt: 'Today',
    description:
      'Synthetic demo matter showing how users organize rental agreements, handover photos, and consultation questions before speaking to an advocate.',
    checklist: [
      { id: 'c1', label: 'Signed leave & license / rental agreement copy', done: true },
      { id: 'c2', label: 'Bank transfer proof of security deposit', done: true },
      { id: 'c3', label: 'Written notice & key-handover acknowledgement', done: false },
      { id: 'c4', label: 'Prepare timeline of communication with landlord', done: false },
    ],
    prepQuestions: [
      'Does the notice period clause allow any deductions without itemized bills?',
      'Should a formal written demand notice be sent before filing a civil claim?',
    ],
    notes: 'Demo personal note — private to user account unless explicitly shared.',
    documentCount: 2,
  },
  {
    id: 'mat-demo-2',
    referenceCode: 'USR-DEMO-102',
    title: 'Defective Appliance Consumer Claim (Demo)',
    category: 'Consumer',
    status: 'NEW',
    updatedAt: 'Yesterday',
    description:
      'Synthetic demo matter organizing tax invoice, warranty card, and service ticket emails for a consumer complaint.',
    checklist: [
      { id: 'c5', label: 'Original invoice & payment receipt', done: true },
      { id: 'c6', label: 'Warranty card & service job sheets', done: false },
      { id: 'c7', label: 'Copies of customer-support escalation emails', done: false },
    ],
    prepQuestions: [
      'What pecuniary jurisdiction applies to the invoice value?',
      'Can this complaint be filed online via e-Daakhil / e-Jagriti?',
    ],
    notes: 'Keep ticket IDs and repair visit dates in chronological order.',
    documentCount: 1,
  },
];

export const SYNTHETIC_DOCUMENTS: SyntheticDocument[] = [
  {
    id: 'doc-demo-1',
    fileName: 'Sample_Rental_Agreement_Demo.pdf',
    category: 'Contract / Agreement',
    pages: 6,
    language: 'English',
    status: 'READY',
    uploadedAt: 'Synthetic Demo File',
    summary:
      'Illustrative plain-language breakdown of a residential leave-and-license agreement. Highlights monthly rent, security deposit refund window, lock-in period, and notice requirements.',
    parties: ['Landlord (Licensor — Demo Party A)', 'Tenant (Licensee — Demo Party B)'],
    keyDates: [
      { label: 'Commencement date', value: '01 Jan 2026 (Sample)', page: 1 },
      { label: 'Lock-in end date', value: '30 Jun 2026 (Sample)', page: 3 },
      { label: 'Deposit refund timeline', value: 'Within 30 days of handover', page: 4 },
    ],
    clauses: [
      {
        title: 'Security Deposit & Deductions',
        page: 4,
        note: 'States refundable deposit must be returned after adjusting unpaid utilities or documented damage.',
      },
      {
        title: 'Termination & Notice Period',
        page: 5,
        note: 'Requires 1 month written notice from either party after the lock-in period.',
      },
    ],
  },
  {
    id: 'doc-demo-2',
    fileName: 'Sample_Consumer_Invoice_Notice_Demo.pdf',
    category: 'Legal Notice / Proof',
    pages: 3,
    language: 'English / Hindi',
    status: 'READY',
    uploadedAt: 'Synthetic Demo File',
    summary:
      'Illustrative breakdown of a consumer grievance notice summarizing product defect history, service-center visits, and requested replacement or refund.',
    parties: ['Consumer (Complainant — Demo)', 'Electronics Retail Pvt. Ltd. (Demo)'],
    keyDates: [
      { label: 'Purchase date', value: '14 Aug 2025 (Sample)', page: 1 },
      { label: 'Response window requested', value: '15 days from receipt', page: 3 },
    ],
    clauses: [
      {
        title: 'Deficiency & Relief Sought',
        page: 2,
        note: 'Requests full refund or replacement plus documented repair charges.',
      },
    ],
  },
];

export const LEGAL_GLOSSARY: { term: string; hindi: string; explanation: string }[] = [
  {
    term: 'FIR (First Information Report)',
    hindi: 'प्रथम सूचना रिपोर्ट (एफ.आई.आर.)',
    explanation:
      'Written record prepared by police when they receive information about a cognizable offence.',
  },
  {
    term: 'Affidavit',
    hindi: 'शपथ पत्र',
    explanation:
      'A written statement of facts signed and sworn before an authorized oath commissioner, notary, or magistrate.',
  },
  {
    term: 'Injunction',
    hindi: 'निषेधाज्ञा',
    explanation:
      'A civil court order requiring a party to do or stop doing a specific act to prevent harm while a dispute is heard.',
  },
  {
    term: 'Caveat',
    hindi: 'कैविएट (पूर्व सूचना याचिका)',
    explanation:
      'A formal notice requesting a civil court not to pass an interim order without first giving the filer a chance to be heard.',
  },
  {
    term: 'Vakalatnama',
    hindi: 'वकालतनामा',
    explanation:
      'A written document authorizing a qualified advocate to appear and plead on a client’s behalf in court.',
  },
  {
    term: 'Limitation Period',
    hindi: 'परिसीमा अवधि',
    explanation:
      'The statutory time window within which a civil suit, appeal, or legal application must be filed.',
  },
];

/**
 * Generates an honest preview-mode assistant reply.
 * Matches only explicitly supported demo topics and abstains safely on anything else
 * (never fabricating statute sections or case citations before Phase 3 RAG ingestion).
 */
export function buildPreviewAssistantReply(
  question: string,
  _uiLang: UserLang,
  style: ResponseStyle,
): Omit<ChatMessage, 'id' | 'role' | 'timestamp'> {
  const q = question.toLowerCase();
  // Detect response language strictly from the user's message (independent of UI language)
  const isHindi = /[\u0900-\u097F]/.test(question);
  const outLang: UserLang = isHindi ? 'hi' : 'en';

  const stylePrefix =
    style === 'STEP_BY_STEP'
      ? outLang === 'hi'
        ? 'चरण-दर-चरण सामान्य जानकारी (प्रीव्यू मोड):\n\n'
        : 'Step-by-step overview (Preview Mode):\n\n'
      : '';

  if (q.includes('salary') || q.includes('wage') || q.includes('वेतन') || q.includes('employer')) {
    return {
      language: outLang,
      status: 'ANSWERED',
      text:
        outLang === 'hi'
          ? `${stylePrefix}यदि आपका नियोक्ता अर्जित वेतन रोक रहा है, तो उपलब्ध उपाय आपके रोजगार के प्रकार, राज्य के कानून और वेतन सीमा पर निर्भर करते हैं:\n\n1. लिखित प्रमाण सहेजें: नियुक्ति पत्र, वेतन पर्ची, बैंक स्टेटमेंट और उपस्थिति रिकॉर्ड।\n2. लिखित मांग भेजें: ईमेल या रजिस्टर्ड डाक से बकाया अवधि व राशि का स्पष्ट विवरण भेजें।\n3. लागू मंच जांचें: राज्य के शॉप्स एंड एस्टैब्लिशमेंट्स अधिनियम, श्रम आयुक्त कार्यालय या सिविल वसूली के विकल्प स्थिति के अनुसार लागू होते हैं।`
          : `${stylePrefix}If your employer withholds earned salary, your legal options depend on your employment category, state legislation, and applicable wage thresholds:\n\n1. Preserve written evidence: offer/appointment letter, payslips, bank statements, attendance logs, and emails.\n2. Send a clear written demand: state the unpaid period, amount due, and a reasonable timeline.\n3. Identify the proper forum: remedies may lie under state Shops & Establishments Acts, applicable wage/labour authorities, or civil recovery—commencement and applicability must be checked before filing.`,
      citations: [
        {
          id: 'cit-wage-1',
          title: 'Indian Wage & Labour Statutory Framework (Preview Fixture)',
          authority: 'Ministry of Labour & Employment / State Governments',
          documentType: 'STATUTE_OVERVIEW',
          section: 'Payment of Wages & Code on Wages — Commencement Check Required',
          page: 1,
          statusNote: 'Preview fixture · Live corpus section linking activates in Phase 3',
          sourceUrl: 'https://www.indiacode.nic.in/',
          excerpt:
            'In Phase 3, live answers retrieve exact ingested statutory passages from India Code with verified commencement dates and section text.',
        },
      ],
      limitations:
        outLang === 'hi'
          ? 'प्रीव्यू मोड: यह केवल सामान्य जानकारी है। लागू राज्य नियमों और समय-सीमा के लिए योग्य अधिवक्ता से परामर्श करें।'
          : 'Preview Mode: General legal information only. Check state-specific applicability and limitation periods with a qualified advocate.',
    };
  }

  if (q.includes('consumer') || q.includes('उपभोक्ता') || q.includes('complaint') || q.includes('refund')) {
    return {
      language: outLang,
      status: 'ANSWERED',
      text:
        outLang === 'hi'
          ? `${stylePrefix}उपभोक्ता शिकायत दर्ज करने के लिए सामान्यतः निम्नलिखित दस्तावेज़ और चरण महत्वपूर्ण होते हैं:\n\n1. खरीद का प्रमाण: बिल/इनवॉइस, रसीद, वारंटी कार्ड और भुगतान लेनदेन का विवरण।\n2. शिकायत का रिकॉर्ड: विक्रेता या सेवा प्रदाता को भेजे गए ईमेल, टिकट नंबर या लिखित नोटिस।\n3. स्पष्ट विवरण: वस्तु में खराबी या सेवा में कमी का विवरण, तारीखें और मांगी गई राहत।\n4. अधिकार क्षेत्र: दावे की राशि के अनुसार जिला, राज्य या राष्ट्रीय उपभोक्ता आयोग में आवेदन किया जाता है।`
          : `${stylePrefix}Filing a consumer complaint in India generally involves gathering clear documentary proof before approaching the appropriate Consumer Disputes Redressal Commission:\n\n1. Proof of purchase: tax invoice, receipt, warranty card, or digital payment confirmation.\n2. Communication trail: emails, support tickets, repair job sheets, or a written grievance notice to the seller/service provider.\n3. Statement of facts & relief: concise chronology of the defect or deficiency and the refund, replacement, or compensation sought.\n4. Check pecuniary & territorial jurisdiction and statutory limitation before filing.`,
      citations: [
        {
          id: 'cit-cons-1',
          title: 'Consumer Protection Act, 2019 (Preview Fixture)',
          authority: 'Parliament of India · India Code',
          documentType: 'CENTRAL_ACT',
          section: 'Consumer Complaint & Commission Jurisdiction Overview',
          page: 1,
          statusNote: 'Preview fixture · Live ingested Act passages connect in Phase 3',
          sourceUrl: 'https://www.indiacode.nic.in/',
          excerpt:
            'In Phase 3, this card displays the exact verified statutory section text and page reference from the ingested official Act PDF.',
        },
      ],
      limitations:
        outLang === 'hi'
          ? 'प्रीव्यू मोड: वर्तमान शुल्क और ऑनलाइन फाइलिंग नियमों की पुष्टि आधिकारिक पोर्टल से करें।'
          : 'Preview Mode: Confirm current filing fees, pecuniary limits, and online filing steps on official consumer commission portals.',
    };
  }

  if (q.includes('civil') || q.includes('criminal') || q.includes('सिविल') || q.includes('आपराधिक')) {
    return {
      language: outLang,
      status: 'ANSWERED',
      text:
        outLang === 'hi'
          ? `${stylePrefix}भारत में सिविल और आपराधिक मामलों के बीच मुख्य अंतर:\n\n• सिविल मामला: निजी अधिकारों, संपत्ति, अनुबंध, किराया या मुआवजे के विवादों से जुड़ा होता है। इसमें सामान्यतः निषेधाज्ञा, अनुबंध पालन या क्षतिपूर्ति मांगी जाती है।\n• आपराधिक मामला: कानून द्वारा परिभाषित अपराधों (जैसे चोरी, धोखाधड़ी, हमला) से जुड़ा होता है, जिसमें पुलिस जांच/अभियोजन और दोष सिद्ध होने पर दंड या जुर्माना होता है।\n• कुछ परिस्थितियों (जैसे चेक बाउंस या धोखाधड़ी) में दोनों प्रकार के उपाय अलग-अलग लागू हो सकते हैं।`
          : `${stylePrefix}Key differences between civil disputes and criminal cases in India:\n\n• Civil proceedings address private rights and obligations (property, contracts, family, recovery, or injunctions). The remedy is typically compensation, declaration, or specific performance.\n• Criminal proceedings address offences defined by statute against the State/society, involving investigation/prosecution and penalties (fine or imprisonment) if proved beyond reasonable doubt.\n• Certain fact patterns (such as fraud or dishonour of cheque) can give rise to separate civil and criminal proceedings.`,
      citations: [
        {
          id: 'cit-proc-1',
          title: 'Indian Civil & Criminal Procedure Overview (Preview Fixture)',
          authority: 'Legislative Department · India Code',
          documentType: 'OVERVIEW',
          section: 'CPC / BNSS Procedural Distinction',
          page: 1,
          statusNote: 'Preview fixture · Live statutory passages connect in Phase 3',
          sourceUrl: 'https://www.indiacode.nic.in/',
          excerpt:
            'Live Phase 3 retrieval maps exact procedural sections across CPC and applicable criminal procedure codes.',
        },
      ],
      limitations:
        outLang === 'hi'
          ? 'प्रीव्यू मोड: किसी विशिष्ट विवाद के वर्गीकरण हेतु योग्य अधिवक्ता से परामर्श लें।'
          : 'Preview Mode: Whether specific facts involve civil, criminal, or parallel remedies requires review by a qualified advocate.',
    };
  }

  if (q.includes('ipc') || q.includes('bns') || q.includes('420') || q.includes('संहिता')) {
    return {
      language: outLang,
      status: 'ANSWERED',
      text:
        outLang === 'hi'
          ? `${stylePrefix}भारतीय न्याय संहिता, 2023 (BNS) ने 1 जुलाई 2024 से लागू होने के बाद भारतीय दंड संहिता, 1860 (IPC) का स्थान लिया है, हालांकि 1 जुलाई 2024 से पहले हुए मामलों और लंबित कार्यवाहियों पर पुराने प्रावधान प्रासंगिक हो सकते हैं।\n\n• किसी भी विशिष्ट धारा की तुलना करते समय घटना की तिथि और आधिकारिक पाठ की जांच आवश्यक है।\n• Phase 3 में आधिकारिक BNS और ऐतिहासिक IPC पाठ के जुड़ने के बाद सटीक धारा-दर-धारा उद्धरण उपलब्ध होंगे।`
          : `${stylePrefix}The Bharatiya Nyaya Sanhita, 2023 (BNS) replaced the Indian Penal Code, 1860 (IPC) for offences committed on or after its commencement date (1 July 2024), while historical IPC provisions remain relevant to earlier events and ongoing proceedings.\n\n• Exact section mapping should never be guessed—always verify the exact wording, ingredients, and date of the alleged event against official statutory text.\n• Full section-by-section hybrid lookup (FAISS + PostgreSQL FTS exact identifier matching) activates in Phase 3 once official India Code texts are ingested.`,
      citations: [
        {
          id: 'cit-bns-1',
          title: 'Bharatiya Nyaya Sanhita, 2023 / Historical IPC (Preview Fixture)',
          authority: 'Legislative Department · India Code',
          documentType: 'CENTRAL_ACT',
          section: 'Commencement & Statutory Transition Note',
          page: 1,
          statusNote: 'Preview fixture · Exact section text loads once corpus is ingested',
          sourceUrl: 'https://www.indiacode.nic.in/',
          excerpt:
            'Inquire-X tracks historical and current statutes as separate versioned sources so outdated provisions are never presented as current law.',
        },
      ],
      limitations:
        outLang === 'hi'
          ? 'प्रीव्यू मोड: विशिष्ट धारा संख्या के सटीक मिलान के लिए आधिकारिक India Code पाठ देखें।'
          : 'Preview Mode: Do not rely on memory for section numbers across IPC and BNS; verify directly against official text or with an advocate.',
    };
  }

  // Honest abstention (Rule 8 & Rule 9 of Inquire-x Project.md!)
  return {
    language: outLang,
    status: 'INSUFFICIENT_EVIDENCE',
    text:
      outLang === 'hi'
        ? 'प्रीव्यू मोड में इस विशिष्ट प्रश्न के लिए सत्यापित आधिकारिक कानूनी स्रोत अभी उपलब्ध नहीं हैं। Inquire-X बिना प्रमाण के कोई धारा या निर्णय गढ़ता नहीं है।\n\nआप ऊपर दिए गए नमूना प्रश्नों (बकाया वेतन, उपभोक्ता शिकायत, सिविल बनाम आपराधिक, IPC/BNS) को आज़मा सकते हैं—या Phase 3 में आधिकारिक भारतीय कानूनी कॉर्पस जुड़ने के बाद कोई भी विस्तृत प्रश्न पूछ सकते हैं।'
        : 'I do not have verified ingested legal sources in Preview Mode to answer this specific question reliably. Inquire-X abstains rather than guessing or inventing legal provisions or case citations.\n\nYou can try one of the supported preview topics (Unpaid salary, Consumer complaint, Civil vs. Criminal, or IPC to BNS transition), or check official statutes directly on India Code. Live hybrid RAG over the curated Indian legal corpus activates in Phase 3.',
    citations: [],
    limitations:
      outLang === 'hi'
        ? 'प्रमाण अपर्याप्त — आधिकारिक स्रोत या योग्य अधिवक्ता से जांच करें।'
        : 'Abstained due to unconfigured live corpus in Preview Mode — verify with official sources or a qualified advocate.',
  };
}
