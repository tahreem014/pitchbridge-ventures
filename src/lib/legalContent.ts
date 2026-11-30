import type { PolicyDocument } from "@/lib/legal";

// The text of the Terms of Service and the Privacy Policy. A string is a paragraph, an array of strings is a list.
// These are DRAFT platform policies: they describe how PitchBridge works today and must be reviewed by a qualified
// lawyer before production use. Change the version in src/lib/legal.ts (and the database) when the meaning changes.

export type LegalBlock = string | string[];
export interface LegalSection { id: string; title: string; blocks: LegalBlock[] }
export interface LegalDocumentContent { summary: string[]; sections: LegalSection[] }

const TERMS: LegalDocumentContent = {
  summary: [
    "PitchBridge connects entrepreneurs who share business ideas with investors and other participants who may want to take part in them.",
    "You are responsible for what you post, for keeping other people's confidential information private, and for the agreements you choose to make.",
    "PitchBridge does not give legal, financial or investment advice, is not a party to the agreements between users, and cannot guarantee that an idea is protected.",
    "Nothing about equity, ownership or money is agreed on PitchBridge until both people sign an agreement.",
  ],
  sections: [
    {
      id: "about",
      title: "1. About these terms",
      blocks: [
        "These Terms of Service (\"terms\") explain the rules for using PitchBridge, the website and app where entrepreneurs present business ideas and investors and other participants discover them, ask to see more, propose how they would take part and sign agreements.",
        "By creating an account or using PitchBridge you agree to these terms and to our Privacy Policy. If you do not agree, please do not use PitchBridge.",
      ],
    },
    {
      id: "accounts",
      title: "2. User accounts",
      blocks: [
        "There are two kinds of account:",
        [
          "Entrepreneur: you publish ideas and pitches, decide who may see the private parts, and answer proposals.",
          "Investor / Participant: you discover ideas, ask to unlock them and propose how you would take part.",
        ],
        "One person may hold both kinds of account and switch between them. Co-founder, equity holder, investor and contractor are ways of taking part in a particular startup, chosen in each proposal. They are not separate accounts and do not give anyone extra rights on the platform.",
        "You must be at least 18 years old and able to enter into agreements where you live. The information you give when you sign up, including your name and email address, must be true and kept up to date.",
        "Entrepreneurs may be asked to verify their identity before publishing new pitches. A Verified badge only means that the identity check was passed; it is not a recommendation of the person or their idea.",
      ],
    },
    {
      id: "profile",
      title: "3. Personal and profile information",
      blocks: [
        "Your profile (name, photo, headline, biography, company, location and website) and your microsite, if you publish one, can be seen by other users and, where the page is public, by visitors who are not signed in. Do not put anything in your profile that you want to keep private.",
        "How we collect, use and protect personal information is explained in the Privacy Policy.",
      ],
    },
    {
      id: "pitches",
      title: "4. Pitch and business information",
      blocks: [
        "An idea has a public part (for example its title, summary, category, stage, funding goal and public materials) and may have a private detailed pitch (for example its business model, target customers, market research, financial estimates and confidential materials).",
        "The public part can be seen by anyone who can see the idea. The private part is only shown to people the entrepreneur has approved and who have accepted the entrepreneur's confidentiality terms.",
        "You are responsible for the accuracy of what you publish. Do not present estimates, projections or plans as guarantees, and do not publish information you are not allowed to share.",
      ],
    },
    {
      id: "uploads",
      title: "5. Uploaded documents and media",
      blocks: [
        "You may upload documents, images and videos to support a pitch, and photos for identity verification. You must own them or have permission to use them, and they must not contain malware, other people's personal information without their consent, or unlawful content.",
        "You keep ownership of what you upload. You give PitchBridge permission to store, copy, process and display it only as needed to run the platform for you, for example to show public materials to visitors, to make watermarked copies of confidential documents for approved viewers, and to keep backups.",
        "We may limit the size, number and type of files, and may remove files that break these terms.",
      ],
    },
    {
      id: "confidentiality",
      title: "6. Confidentiality and access permissions",
      blocks: [
        "To see the private part of an idea, a participant sends an Unlock Idea request: they choose how they would take part, propose terms, and accept the entrepreneur's confidentiality agreement (NDA) before the request is sent. The entrepreneur can accept, decline or send a counter-proposal, and can later revoke access.",
        "If you are given access to confidential information, you must keep it confidential, use it only to decide whether to take part in that venture, and not copy, share or publish it, as set out in the confidentiality agreement you accepted.",
        "PitchBridge records who accepted which confidentiality terms and when, watermarks confidential documents with the viewer's name, and logs when confidential material is opened. These records can help as evidence and discourage misuse, but they cannot stop every misuse, and PitchBridge does not guarantee that confidential information will never be disclosed.",
      ],
    },
    {
      id: "acceptable-use",
      title: "7. User responsibilities and acceptable use",
      blocks: [
        "When using PitchBridge you must not:",
        [
          "give false information, pretend to be someone else, or misrepresent your experience, funds or authority;",
          "post ideas, documents or media that you do not have the right to share, or that copy someone else's work;",
          "use, copy or share another user's confidential information outside the permission you were given;",
          "harass, threaten, spam or defraud other users, or ask them for money outside an agreement both of you signed;",
          "offer or promote investments in a way that breaks the securities, financial-services or consumer-protection laws that apply to you;",
          "try to get around access controls, read data you are not allowed to see, overload the service, or use bots or scrapers without our permission;",
          "upload malware or anything unlawful, hateful or sexually explicit.",
        ],
        "You are responsible for checking that what you do on PitchBridge is lawful where you live, including any rules about raising or investing money.",
      ],
    },
    {
      id: "ip",
      title: "8. Intellectual property and idea ownership",
      blocks: [
        "You keep whatever rights you have in your ideas, pitches and materials. Using PitchBridge does not transfer ownership of an idea to PitchBridge or to another user.",
        "PitchBridge keeps a dated history of pitch versions and contributions so you can show what you shared and when. This history is a record, not a registration: it does not by itself create, prove or protect ownership, a patent, copyright, trademark or trade secret. If an idea is valuable, consider taking legal advice about formal protection.",
        "Ownership of work created together, of existing intellectual property and of contributions is only what the people involved agree in a signed agreement.",
        "The PitchBridge name, design and software belong to PitchBridge and may not be copied without permission.",
      ],
    },
    {
      id: "interactions",
      title: "9. Investor and entrepreneur interactions",
      blocks: [
        "PitchBridge is a meeting place. We do not check, recommend or endorse any idea, user or proposal, and we are not a broker, investment adviser, fund, bank or party to any deal.",
        "A proposal (including one sent with an Unlock Idea request) is only an offer to discuss terms. Accepting a proposal starts an agreement for both people to review; it does not give anyone equity, ownership, a role, payment or any other right or obligation.",
        "Do your own checks before relying on anything another user says. Decisions to invest, join or work with a startup are yours, and any risk of loss is yours.",
        "Messages between users are private to the people in the conversation, but please keep them professional and do not use them to share confidential information you are not allowed to share.",
      ],
    },
    {
      id: "agreements",
      title: "10. Agreements and electronic signatures",
      blocks: [
        "PitchBridge offers agreement templates for each way of taking part (co-founder, equity holder, investor and contractor). The people involved choose and edit the terms; PitchBridge does not decide them.",
        "Agreements are signed electronically: each person reviews the final version, types their legal name, gives consent and confirms with a code sent to their email. PitchBridge stores the signed version, a fingerprint of its text, the time and technical details as evidence of who signed what.",
        "The templates were written for this platform and have not been reviewed by a lawyer. Whether an electronically signed agreement is valid and enforceable depends on the laws that apply to the people involved and to the deal, and some deals (for example issuing shares) may need extra formal steps or filings. PitchBridge does not guarantee that any agreement is legally enforceable in every jurisdiction. Take independent legal advice before signing.",
        "Equity, ownership, payment and other obligations exist only as written in an agreement that every party has signed.",
      ],
    },
    {
      id: "payments",
      title: "11. Payments",
      blocks: [
        "PitchBridge does not currently collect, hold or transfer investment money or payments between users. Any money agreed in a signed agreement is paid directly between the people involved, outside PitchBridge, and they are responsible for doing so lawfully, including any taxes.",
        "If PitchBridge introduces paid plans or features, their prices and terms will be shown before you pay, and you will be asked to agree to them separately.",
      ],
    },
    {
      id: "security",
      title: "12. Account security and data protection",
      blocks: [
        "Keep your password and email account secure, do not share your login, and tell us straight away if you think someone else has used your account. You are responsible for what happens through your account unless it was caused by our failure.",
        "We protect the platform with measures such as access rules on every table, private file storage, time-limited links to confidential files and encrypted connections. No online service is completely secure, so we cannot promise that information will never be lost, accessed or disclosed without permission.",
      ],
    },
    {
      id: "suspension",
      title: "13. Suspension and closing accounts",
      blocks: [
        "You can stop using PitchBridge at any time. We may limit, suspend or close an account that breaks these terms, puts other users at risk or is required to be closed by law. Records that other users rely on, such as signed agreements and confidentiality acceptances, may be kept as described in the Privacy Policy.",
      ],
    },
    {
      id: "liability",
      title: "14. Disclaimers and limits of responsibility",
      blocks: [
        "PitchBridge is provided as it is and as available. To the extent the law allows, we are not responsible for the content users post, for the outcome of any deal, for losses caused by other users, or for indirect losses. Nothing in these terms limits responsibility that cannot be limited by law.",
      ],
    },
    {
      id: "changes",
      title: "15. Changes to these terms",
      blocks: [
        "We may update these terms as PitchBridge changes. The date and version at the top of this page show when they last changed. If the changes are important, we will ask you to read and accept the new version before you continue using PitchBridge. If you do not accept them, you can stop using PitchBridge and ask us to close your account.",
      ],
    },
    {
      id: "law",
      title: "16. Governing law and contact",
      blocks: [
        "Which country's laws govern these terms, and where disputes are decided, will be set out here after legal review.",
        "Questions about these terms can be sent to the PitchBridge team. [Contact email to be added before launch.]",
      ],
    },
  ],
};

const PRIVACY: LegalDocumentContent = {
  summary: [
    "We collect what you give us (account, profile, pitches, files, messages, proposals and agreements) and some records the platform creates (for example who accepted which confidentiality terms and when).",
    "Your public profile and the public part of your ideas can be seen by others. Private pitch details, messages, proposals, agreements and identity documents are only shown to the people who are allowed to see them.",
    "We use your information to run PitchBridge and keep it safe. We do not sell it.",
  ],
  sections: [
    {
      id: "about",
      title: "1. About this policy",
      blocks: [
        "This Privacy Policy explains what information PitchBridge collects about you, how it is used and stored, who can see it, and the choices you have. It applies to everyone who uses the PitchBridge website and app.",
      ],
    },
    {
      id: "account",
      title: "2. User account information",
      blocks: [
        [
          "Your email address and a password (stored only as a secure hash by our authentication provider, never in readable form).",
          "If you sign in with Google: your name, email address and profile photo from your Google account.",
          "Your account type (entrepreneur, investor / participant, or both) and which one you are currently using.",
          "When you accepted these policies and which version you accepted.",
        ],
      ],
    },
    {
      id: "profile",
      title: "3. Personal and profile information",
      blocks: [
        "Your name, profile photo, headline, biography, company, location and website, and your microsite if you publish one. This information is public: other users and, for published microsites, visitors who are not signed in can see it.",
        "Identity verification (entrepreneurs): your legal name and photos of your national identity card and of yourself. The photos are kept in private storage that only the review process can open, and are deleted once the review is finished. We keep the result, your legal name, the last four digits of the card number and a one-way fingerprint of the number (to prevent duplicate accounts), never the full number in readable form.",
      ],
    },
    {
      id: "pitch",
      title: "4. Pitch and business information",
      blocks: [
        "The ideas you create: the public part (title, summary, category, stage, funding goal, presenter or company details and public materials) and the private detailed pitch (business model, target customers, market research, financial estimates and confidential materials).",
        "Version history and contribution records for your pitches, milestones, KPIs and other startup performance information you add.",
      ],
    },
    {
      id: "uploads",
      title: "5. Uploaded documents and media",
      blocks: [
        "Documents, images and videos you upload, with their name, size and type. Public materials can be seen by anyone who can see the idea. Confidential materials are kept in private storage and are only opened through short-lived links for people with access; documents are delivered as a copy stamped with the viewer's name and email.",
      ],
    },
    {
      id: "activity",
      title: "6. Messages, proposals, agreements and activity records",
      blocks: [
        [
          "Messages you send and receive, and when they were read.",
          "Unlock requests and proposals: the participation type, proposed terms, counter-proposals and their status.",
          "Agreements: their terms, versions, and the signature evidence (typed name, time, a fingerprint of the signed text, and technical details).",
          "Confidentiality (NDA) acceptances: your name, email, the exact text accepted, the time, your IP address and browser details.",
          "An access log for each idea: requests, decisions and when confidential material was opened.",
          "Notifications, idea views and saves (used for the founder's analytics).",
        ],
      ],
    },
    {
      id: "use",
      title: "7. How we use your information",
      blocks: [
        [
          "to create and run your account and show your profile and ideas to other users;",
          "to let you message, request access, send proposals and sign agreements, and to notify you about them;",
          "to enforce the access permissions you and others set, and to keep evidence of confidentiality acceptances and signatures;",
          "to verify the identity of entrepreneurs who ask for it;",
          "to show founders analytics about interest in their ideas, such as views, saves and proposals;",
          "to keep PitchBridge secure, prevent misuse and fix problems;",
          "to meet legal obligations.",
        ],
        "We do not sell your personal information and do not use it for advertising.",
      ],
    },
    {
      id: "access",
      title: "8. Confidentiality and who can see what",
      blocks: [
        [
          "Everyone, including visitors who are not signed in: your public profile, published microsites and company pages, and the public part of published ideas.",
          "Signed-in users: the same, plus the public materials of ideas.",
          "Only people the founder approved, after accepting the founder's confidentiality terms: the detailed pitch and confidential materials of that idea.",
          "Only the two people involved: messages, proposals, agreements and their signature records.",
          "Only you: your notifications, your policy acceptances and your identity verification status.",
        ],
        "These rules are enforced by the database itself, not only by the app's screens.",
      ],
    },
    {
      id: "storage",
      title: "9. How your information is stored and shared",
      blocks: [
        "PitchBridge runs on Supabase, a hosted database, authentication and file-storage service. Your information is stored on their servers, which may be in another country. Information is sent over encrypted (HTTPS) connections.",
        "We share information only with the service providers that help us run PitchBridge (hosting and storage, sending emails such as signing codes, and Google if you choose to sign in with Google), with other users as described above, and where the law requires it.",
      ],
    },
    {
      id: "retention",
      title: "10. How long we keep information",
      blocks: [
        "We keep your information while your account is open. Identity card photos are deleted after review. If you close your account, we delete or anonymise your information, except records that other people rely on or that we need to keep by law, such as signed agreements, signature evidence, confidentiality acceptances and access logs, which may be kept for as long as they may be needed as evidence.",
      ],
    },
    {
      id: "security",
      title: "11. Account security and data protection",
      blocks: [
        "We use access rules on every table, private storage for confidential files and identity documents, short-lived links, watermarking and one-way fingerprints to protect your information. No online service can be completely secure, so please use a strong password, keep your email account safe and tell us if you think your account has been misused.",
      ],
    },
    {
      id: "rights",
      title: "12. Your choices and rights",
      blocks: [
        "You can see and change most of your information in your profile and on your pages. You can ask us for a copy of your information, to correct it, or to delete your account. Depending on where you live, you may have further rights under data-protection law, such as objecting to some uses. We will respond within a reasonable time.",
        "Browser storage: PitchBridge stores your sign-in session and a few preferences (such as which account type you are using) in your browser. It does not use advertising or tracking cookies.",
      ],
    },
    {
      id: "children",
      title: "13. Children",
      blocks: ["PitchBridge is for adults. It is not meant for anyone under 18, and we do not knowingly collect their information."],
    },
    {
      id: "payments",
      title: "14. Payments",
      blocks: [
        "PitchBridge does not currently process payments, so we do not collect card or bank details. If paid features are added, the payment details will be handled by a payment provider and this policy will be updated first.",
      ],
    },
    {
      id: "changes",
      title: "15. Changes to this policy",
      blocks: [
        "We may update this policy as PitchBridge changes. The date and version at the top show when it last changed. If the changes are important, we will ask you to read and accept the new version before you continue.",
      ],
    },
    {
      id: "contact",
      title: "16. Contact",
      blocks: ["Questions or requests about your information can be sent to the PitchBridge team. [Contact email to be added before launch.]"],
    },
  ],
};

export const LEGAL_CONTENT: Record<PolicyDocument, LegalDocumentContent> = {
  terms_of_service: TERMS,
  privacy_policy: PRIVACY,
};
