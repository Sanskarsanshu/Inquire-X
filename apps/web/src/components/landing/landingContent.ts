export type Lang = 'en' | 'hi';

export interface PreviewSample {
  id: string;
  label: string;
  question: string;
  summary: string;
  keyPoints: string[];
  sourceTitle: string;
  sourceMeta: string;
  sourceNote: string;
}

export interface LandingCopy {
  nav: {
    aiAssistant: string;
    documents: string;
    howItWorks: string;
    matters: string;
    legalAid: string;
    advocateLogin: string;
    adminLogin: string;
    signIn: string;
    langSwitchLabel: string;
    langSwitchAria: string;
  };
  hero: {
    line1: string;
    line2: string;
    subline: string;
    cta: string;
    pillars: { id: string; label: string }[];
  };
  journey: {
    eyebrow: string;
    title: string;
    subtitle: string;
    steps: { number: string; title: string; description: string }[];
  };
  preview: {
    eyebrow: string;
    title: string;
    subtitle: string;
    badge: string;
    sourcesLabel: string;
    disclaimer: string;
    ctaLabel: string;
    samples: PreviewSample[];
  };
  capabilities: {
    eyebrow: string;
    title: string;
    subtitle: string;
    cards: {
      id: string;
      tag: string;
      title: string;
      description: string;
      href: string;
      actionLabel: string;
    }[];
  };
  legalAid: {
    eyebrow: string;
    title: string;
    description: string;
    nalsaLabel: string;
    indiaCodeLabel: string;
    note: string;
  };
  trust: {
    eyebrow: string;
    title: string;
    items: { title: string; description: string }[];
    disclaimerTitle: string;
    disclaimerBody: string;
  };
  footer: {
    tagline: string;
    userLinksTitle: string;
    portalsTitle: string;
    applyAdvocate: string;
    legalLinksTitle: string;
    privacy: string;
    terms: string;
    aiDisclaimer: string;
    grievance: string;
    getStarted: string;
    copyright: string;
  };
}

export const LANDING_COPY: Record<Lang, LandingCopy> = {
  en: {
    nav: {
      aiAssistant: 'AI Assistant',
      documents: 'Documents',
      howItWorks: 'How It Works',
      matters: 'My Matters',
      legalAid: 'Legal Aid',
      advocateLogin: 'Advocate Login',
      adminLogin: 'Admin Login',
      signIn: 'Sign In',
      langSwitchLabel: 'हिन्दी',
      langSwitchAria: 'Switch language to Hindi',
    },
    hero: {
      line1: 'Understanding',
      line2: 'Your Legal Rights.',
      subline:
        'Plain-language Indian legal guidance in English & Hindi—grounded in official sources, built for everyone.',
      cta: 'Ask AI Legal Assistant',
      pillars: [
        { id: 'bilingual', label: 'Bilingual RAG' },
        { id: 'citations', label: 'Cited Sources' },
        { id: 'ocr', label: 'Document OCR' },
        { id: 'matters', label: 'My Matters' },
        { id: 'legalaid', label: 'Legal Aid' },
        { id: 'prep', label: 'Consult Prep' },
      ],
    },
    journey: {
      eyebrow: 'HOW IT WORKS',
      title: 'Clarity before every legal step.',
      subtitle:
        'Designed for people with no legal background—turn confusing notices, terms, and procedures into clear next steps.',
      steps: [
        {
          number: '01',
          title: 'Ask in English or Hindi',
          description:
            'Describe your legal question in everyday language—English, Hindi, or mixed phrasing—without needing legal jargon.',
        },
        {
          number: '02',
          title: 'Read source-cited explanations',
          description:
            'Every explanation surfaces the underlying Indian statutes, sections, and limitations—and says clearly when evidence is missing.',
        },
        {
          number: '03',
          title: 'Understand your documents',
          description:
            'Upload PDFs, DOCX files, or scanned notices to get plain-language summaries, extracted dates, and key obligations.',
        },
        {
          number: '04',
          title: 'Organize your matter',
          description:
            'Keep documents, notes, checklists, and consultation prep in one private space before speaking with a qualified advocate.',
        },
      ],
    },
    preview: {
      eyebrow: 'BILINGUAL AI LEGAL ASSISTANT',
      title: 'Every answer shows where it comes from.',
      subtitle:
        'No black-box legal claims. Inquire-X distinguishes retrieved legal text from plain-language explanation.',
      badge: 'Illustrative interface preview · Not live legal advice',
      sourcesLabel: 'Cited source reference',
      disclaimer:
        'General legal information only—not individualized legal advice. Verify applicability and commencement dates against official sources or with a qualified advocate.',
      ctaLabel: 'Open AI Legal Assistant',
      samples: [
        {
          id: 'salary',
          label: 'Unpaid Salary',
          question: 'What can I do if my employer refuses to pay my earned salary?',
          summary:
            'If earned wages are withheld, remedies depend on your employment category, wage threshold, and the statute currently in force in your state.',
          keyPoints: [
            'Keep written proof of employment, attendance, payslips, and demand communication.',
            'Applicable procedures vary across state Shops & Establishments Acts, Payment of Wages framework, and civil recovery.',
            'Check commencement and state rules before relying on a specific statutory provision.',
          ],
          sourceTitle: 'Indian Labour & Wage Legislation (Illustrative Reference)',
          sourceMeta: 'Official statutory source · Section & commencement date verified on ingestion',
          sourceNote:
            'Live answers resolve to exact ingested Act sections, page numbers, and official source links.',
        },
        {
          id: 'consumer',
          label: 'Consumer Complaint',
          question: 'What documents are generally needed to file a consumer complaint?',
          summary:
            'Consumer commissions generally look for proof of purchase, details of the defect or deficiency in service, and records of prior communication with the seller.',
          keyPoints: [
            'Invoice, receipt, warranty card, or payment transaction confirmation.',
            'Copies of emails, complaints, or legal notices sent to the business.',
            'Clear summary of the relief sought and supporting photographs or reports.',
          ],
          sourceTitle: 'Consumer Protection Framework (Illustrative Reference)',
          sourceMeta: 'Official statutory source · Jurisdiction & filing thresholds verified on ingestion',
          sourceNote:
            'Live answers link directly to ingested statutory passages and official filing guidelines.',
        },
        {
          id: 'civil-criminal',
          label: 'Civil vs. Criminal',
          question: 'What is the basic difference between a civil dispute and a criminal case?',
          summary:
            'Civil matters typically address private rights, contracts, property, or compensation between parties, whereas criminal proceedings address offences defined by law against the State.',
          keyPoints: [
            'Civil disputes generally seek remedies like injunctions, specific performance, or damages.',
            'Criminal cases involve investigation/prosecution and statutory penalties upon proof beyond reasonable doubt.',
            'Some facts (such as cheque dishonour or fraud) can involve parallel civil and criminal remedies.',
          ],
          sourceTitle: 'Indian Procedural & Substantive Law Overview (Illustrative Reference)',
          sourceMeta: 'Official statutory source · Historical IPC/CrPC & current BNS/BNSS mapped clearly',
          sourceNote:
            'Live answers explicitly note applicable transition dates between historical and current codes.',
        },
      ],
    },
    capabilities: {
      eyebrow: 'BUILT FOR USERS',
      title: 'Everything you need to stay informed and prepared.',
      subtitle:
        'A calm, private workspace that keeps your legal research, documents, and personal matters organized.',
      cards: [
        {
          id: 'assistant',
          tag: 'English & Hindi',
          title: 'Bilingual AI Legal Assistant',
          description:
            'Ask follow-up questions in English or Hindi, inspect source citations, save helpful answers, and flag unclear responses.',
          href: '/user/ai-assistant',
          actionLabel: 'Explore AI Assistant',
        },
        {
          id: 'documents',
          tag: 'PDF · DOCX · OCR',
          title: 'Legal Document Explainer',
          description:
            'Upload legal notices, rental agreements, or contracts to extract key dates, parties, and plain-language summaries privately.',
          href: '/user/documents',
          actionLabel: 'Explore Documents',
        },
        {
          id: 'matters',
          tag: 'Private Workspace',
          title: 'Personal Matters Organizer',
          description:
            'Track your ongoing legal matters with checklists, document folders, timelines, and preparation questions before any consultation.',
          href: '/user/matters',
          actionLabel: 'Open My Matters',
        },
      ],
    },
    legalAid: {
      eyebrow: 'ACCESS TO JUSTICE',
      title: 'Need free legal assistance?',
      description:
        'Legal clarity should never depend on your ability to pay. If you are eligible for free legal aid in India, you can access official government legal services directly.',
      nalsaLabel: 'Visit NALSA (Official)',
      indiaCodeLabel: 'Browse India Code (Official)',
      note: 'Inquire-X is an independent technology platform and is not affiliated with or endorsed by NALSA, the Bar Council of India, or any government body.',
    },
    trust: {
      eyebrow: 'PRIVACY & SAFETY BY DESIGN',
      title: 'Built with strict legal and privacy boundaries.',
      items: [
        {
          title: 'Private by default',
          description:
            'Your documents and personal matters are stored privately with server-enforced access control—never used to train public AI models.',
        },
        {
          title: 'No fabricated citations',
          description:
            'Every citation is checked against real ingested sources. When reliable material is unavailable, Inquire-X abstains honestly.',
        },
        {
          title: 'Human counsel comes first',
          description:
            'AI helps you understand information and prepare—qualified advocates remain essential for individualized legal advice and representation.',
        },
      ],
      disclaimerTitle: 'Important Legal Information Disclaimer',
      disclaimerBody:
        'Inquire-X provides general legal information and AI-assisted document explanations. AI outputs may be incomplete or incorrect and are not a substitute for advice from a qualified advocate. Laws may be amended, repealed, or brought into force on different dates. Verify important information against official sources and consult an advocate for advice about your circumstances.',
    },
    footer: {
      tagline: 'Understand Your Rights. Make Informed Decisions.',
      userLinksTitle: 'User Portal',
      portalsTitle: 'Portals',
      applyAdvocate: 'Apply as Advocate',
      legalLinksTitle: 'Legal & Privacy',
      privacy: 'Privacy Policy',
      terms: 'Terms of Use',
      aiDisclaimer: 'AI Disclaimer',
      grievance: 'Grievance Redressal',
      getStarted: 'Create User Account',
      copyright: 'Inquire-X · User Portal',
    },
  },
  hi: {
    nav: {
      aiAssistant: 'AI सहायक',
      documents: 'दस्तावेज़',
      howItWorks: 'कैसे काम करता है',
      matters: 'मेरे मामले',
      legalAid: 'निःशुल्क सहायता',
      advocateLogin: 'अधिवक्ता लॉगिन',
      adminLogin: 'एडमिन लॉगिन',
      signIn: 'साइन इन',
      langSwitchLabel: 'English',
      langSwitchAria: 'Switch language to English',
    },
    hero: {
      line1: 'अपने अधिकारों को',
      line2: 'सरलता से समझें।',
      subline:
        'अंग्रेज़ी और हिन्दी में सरल भारतीय कानूनी मार्गदर्शन—आधिकारिक स्रोतों पर आधारित, हर नागरिक के लिए।',
      cta: 'AI कानूनी सहायक से पूछें',
      pillars: [
        { id: 'bilingual', label: 'द्विभाषी RAG' },
        { id: 'citations', label: 'सत्यापित स्रोत' },
        { id: 'ocr', label: 'दस्तावेज़ OCR' },
        { id: 'matters', label: 'मेरे मामले' },
        { id: 'legalaid', label: 'कानूनी सहायता' },
        { id: 'prep', label: 'परामर्श तैयारी' },
      ],
    },
    journey: {
      eyebrow: 'यह कैसे काम करता है',
      title: 'हर कानूनी कदम से पहले स्पष्ट समझ।',
      subtitle:
        'बिना किसी कानूनी पृष्ठभूमि वाले नागरिकों के लिए बनाया गया—जटिल नोटिस, शब्दों और प्रक्रियाओं को सरल बनाएं।',
      steps: [
        {
          number: '01',
          title: 'हिन्दी या अंग्रेज़ी में पूछें',
          description:
            'अपना कानूनी प्रश्न आम बोलचाल की भाषा में पूछें—किसी कठिन कानूनी शब्दावली की आवश्यकता नहीं है।',
        },
        {
          number: '02',
          title: 'स्रोत सहित सरल उत्तर पढ़ें',
          description:
            'हर उत्तर संबंधित भारतीय कानून, धाराओं और सीमाओं को स्पष्ट रूप से दिखाता है, और प्रमाण न होने पर ईमानदारी से बताता है।',
        },
        {
          number: '03',
          title: 'अपने दस्तावेज़ समझें',
          description:
            'PDF, DOCX या स्कैन किए गए नोटिस अपलोड करें और मुख्य तारीखें, पक्षकार और सरल सारांश प्राप्त करें।',
        },
        {
          number: '04',
          title: 'अपना मामला व्यवस्थित रखें',
          description:
            'किसी योग्य अधिवक्ता से परामर्श से पहले दस्तावेज़, नोट्स और प्रश्न एक निजी स्थान पर सुरक्षित रखें।',
        },
      ],
    },
    preview: {
      eyebrow: 'द्विभाषी AI कानूनी सहायक',
      title: 'हर उत्तर अपने स्रोत के साथ आता है।',
      subtitle:
        'अनुमान पर आधारित दावे नहीं। Inquire-X मूल कानूनी पाठ और सरल व्याख्या को स्पष्ट रूप से अलग दिखाता है।',
      badge: 'उदाहरण इंटरफ़ेस प्रीव्यू · लाइव कानूनी सलाह नहीं',
      sourcesLabel: 'स्रोत संदर्भ',
      disclaimer:
        'यह केवल सामान्य कानूनी जानकारी है, व्यक्तिगत कानूनी सलाह नहीं। आधिकारिक स्रोतों या योग्य अधिवक्ता से पुष्टि अवश्य करें।',
      ctaLabel: 'AI कानूनी सहायक खोलें',
      samples: [
        {
          id: 'salary',
          label: 'बकाया वेतन',
          question: 'यदि मेरा नियोक्ता मेरा अर्जित वेतन नहीं दे रहा है, तो मैं क्या कर सकता हूँ?',
          summary:
            'अर्जित वेतन रोके जाने पर उपलब्ध कानूनी विकल्प आपके रोजगार के प्रकार, वेतन सीमा और आपके राज्य में लागू कानून पर निर्भर करते हैं।',
          keyPoints: [
            'नियुक्ति पत्र, वेतन पर्ची, उपस्थिति और लिखित मांग का रिकॉर्ड सुरक्षित रखें।',
            'राज्य के शॉप्स एंड एस्टैब्लिशमेंट्स अधिनियम, वेतन भुगतान प्रावधानों और सिविल वसूली के विकल्प स्थिति के अनुसार लागू होते हैं।',
            'किसी भी धारा पर निर्भर होने से पहले उसकी लागू होने की तिथि और राज्य नियम जांचें।',
          ],
          sourceTitle: 'भारतीय श्रम एवं वेतन कानून (उदाहरण संदर्भ)',
          sourceMeta: 'आधिकारिक वैधानिक स्रोत · धारा और लागू तिथि सत्यापित',
          sourceNote:
            'लाइव उत्तर सीधे आधिकारिक अधिनियम की धारा, पृष्ठ संख्या और स्रोत लिंक से जुड़े होते हैं।',
        },
        {
          id: 'consumer',
          label: 'उपभोक्ता शिकायत',
          question: 'उपभोक्ता शिकायत दर्ज करने के लिए सामान्यतः कौन से दस्तावेज़ चाहिए?',
          summary:
            'उपभोक्ता आयोग में शिकायत के लिए खरीद का प्रमाण, वस्तु या सेवा में कमी का विवरण और विक्रेता से हुए पत्राचार का रिकॉर्ड महत्वपूर्ण होता है।',
          keyPoints: [
            'बिल, रसीद, वारंटी कार्ड या भुगतान लेनदेन का प्रमाण।',
            'कंपनी या विक्रेता को भेजे गए ईमेल, शिकायत या कानूनी नोटिस की प्रतियाँ।',
            'मांगी गई राहत का स्पष्ट विवरण और सहायक फोटो या रिपोर्ट।',
          ],
          sourceTitle: 'उपभोक्ता संरक्षण ढांचा (उदाहरण संदर्भ)',
          sourceMeta: 'आधिकारिक वैधानिक स्रोत · क्षेत्राधिकार व सीमा सत्यापित',
          sourceNote:
            'लाइव उत्तर सीधे आधिकारिक वैधानिक अनुच्छेदों और दिशानिर्देशों से जुड़े होते हैं।',
        },
        {
          id: 'civil-criminal',
          label: 'सिविल बनाम आपराधिक',
          question: 'सिविल विवाद और आपराधिक मामले में मुख्य अंतर क्या है?',
          summary:
            'सिविल मामले सामान्यतः निजी अधिकारों, अनुबंध, संपत्ति या मुआवजे से जुड़े होते हैं, जबकि आपराधिक मामले कानून द्वारा परिभाषित अपराधों से संबंधित होते हैं।',
          keyPoints: [
            'सिविल मामलों में मुख्यतः निषेधाज्ञा, अनुबंध पालन या क्षतिपूर्ति जैसे उपाय मांगे जाते हैं।',
            'आपराधिक मामलों में पुलिस जांच/अभियोजन और संदेह से परे प्रमाण के आधार पर दंड का प्रावधान होता है।',
            'कुछ परिस्थितियों (जैसे चेक बाउंस या धोखाधड़ी) में सिविल और आपराधिक दोनों उपाय लागू हो सकते हैं।',
          ],
          sourceTitle: 'भारतीय प्रक्रिया एवं कानून परिचय (उदाहरण संदर्भ)',
          sourceMeta: 'आधिकारिक स्रोत · पुराने IPC/CrPC और नए BNS/BNSS का स्पष्ट अंतर',
          sourceNote:
            'लाइव उत्तर पुराने और वर्तमान कानूनों की लागू तिथियों को स्पष्ट रूप से दर्शाते हैं।',
        },
      ],
    },
    capabilities: {
      eyebrow: 'नागरिकों के लिए निर्मित',
      title: 'जानकारी और तैयारी के लिए सब कुछ एक स्थान पर।',
      subtitle:
        'एक शांत, निजी कार्यक्षेत्र जो आपके कानूनी शोध, दस्तावेज़ों और व्यक्तिगत मामलों को व्यवस्थित रखता है।',
      cards: [
        {
          id: 'assistant',
          tag: 'अंग्रेज़ी और हिन्दी',
          title: 'द्विभाषी AI कानूनी सहायक',
          description:
            'अंग्रेज़ी या हिन्दी में प्रश्न पूछें, स्रोतों की जांच करें, महत्वपूर्ण उत्तर सहेजें और स्पष्टता के साथ आगे बढ़ें।',
          href: '/user/ai-assistant',
          actionLabel: 'AI सहायक देखें',
        },
        {
          id: 'documents',
          tag: 'PDF · DOCX · OCR',
          title: 'कानूनी दस्तावेज़ व्याख्याकार',
          description:
            'कानूनी नोटिस, किराया अनुबंध या समझौते अपलोड करें और प्रमुख तारीखें, पक्षकार व सरल सारांश निजी रूप से समझें।',
          href: '/user/documents',
          actionLabel: 'दस्तावेज़ देखें',
        },
        {
          id: 'matters',
          tag: 'निजी कार्यक्षेत्र',
          title: 'व्यक्तिगत मामला प्रबंधन',
          description:
            'परामर्श से पहले अपने दस्तावेज़, चेकलिस्ट, समयरेखा और प्रश्नों की सूची एक सुरक्षित स्थान पर व्यवस्थित करें।',
          href: '/user/matters',
          actionLabel: 'मेरे मामले खोलें',
        },
      ],
    },
    legalAid: {
      eyebrow: 'न्याय तक पहुँच',
      title: 'क्या आपको निःशुल्क कानूनी सहायता चाहिए?',
      description:
        'कानूनी स्पष्टता कभी भी आर्थिक स्थिति पर निर्भर नहीं होनी चाहिए। यदि आप भारत में निःशुल्क विधिक सहायता के पात्र हैं, तो आप सीधे आधिकारिक सेवाओं तक पहुँच सकते हैं।',
      nalsaLabel: 'NALSA पर जाएं (आधिकारिक)',
      indiaCodeLabel: 'India Code देखें (आधिकारिक)',
      note: 'Inquire-X एक स्वतंत्र तकनीकी मंच है और NALSA, बार काउंसिल ऑफ इंडिया या किसी सरकारी संस्था से संबद्ध नहीं है।',
    },
    trust: {
      eyebrow: 'गोपनीयता और सुरक्षा',
      title: 'कठोर गोपनीयता और कानूनी सीमाओं के साथ निर्मित।',
      items: [
        {
          title: 'डिफ़ॉल्ट रूप से निजी',
          description:
            'आपके दस्तावेज़ और मामले सर्वर-स्तरीय सुरक्षा के साथ निजी रहते हैं और सार्वजनिक AI मॉडल के प्रशिक्षण में उपयोग नहीं होते।',
        },
        {
          title: 'कोई मनगढ़ंत संदर्भ नहीं',
          description:
            'हर उद्धरण वास्तविक आधिकारिक स्रोतों से सत्यापित किया जाता है। पर्याप्त प्रमाण न होने पर सिस्टम स्पष्ट रूप से बताता है।',
        },
        {
          title: 'योग्य अधिवक्ता का स्थान सर्वोपरि',
          description:
            'AI केवल जानकारी समझने और तैयारी में मदद करता है—व्यक्तिगत कानूनी सलाह और प्रतिनिधित्व के लिए योग्य अधिवक्ता आवश्यक हैं।',
        },
      ],
      disclaimerTitle: 'महत्वपूर्ण कानूनी सूचना अस्वीकरण',
      disclaimerBody:
        'Inquire-X सामान्य कानूनी जानकारी और AI-सहायता प्राप्त दस्तावेज़ व्याख्या प्रदान करता है। AI के उत्तर अपूर्ण या त्रुटिपूर्ण हो सकते हैं और किसी योग्य अधिवक्ता की सलाह का विकल्प नहीं हैं। कानूनों में संशोधन, निरसन या लागू होने की तिथियाँ भिन्न हो सकती हैं। कृपया आधिकारिक स्रोतों से पुष्टि करें और अपनी परिस्थिति के लिए योग्य अधिवक्ता से परामर्श लें।',
    },
    footer: {
      tagline: 'अपने अधिकारों को समझें। सूचित निर्णय लें।',
      userLinksTitle: 'उपयोगकर्ता पोर्टल',
      portalsTitle: 'पोर्टल',
      applyAdvocate: 'अधिवक्ता आवेदन',
      legalLinksTitle: 'कानूनी और गोपनीयता',
      privacy: 'गोपनीयता नीति',
      terms: 'उपयोग की शर्तें',
      aiDisclaimer: 'AI अस्वीकरण',
      grievance: 'शिकायत निवारण',
      getStarted: 'उपयोगकर्ता खाता बनाएं',
      copyright: 'Inquire-X · उपयोगकर्ता पोर्टल',
    },
  },
};
