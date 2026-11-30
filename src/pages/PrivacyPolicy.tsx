import { LegalDocumentPage } from "@/components/legal/LegalDocumentPage";

// Public: readable without signing in, linked from the sign-in and signup screens.
const PrivacyPolicy = () => <LegalDocumentPage document="privacy_policy" />;
export default PrivacyPolicy;
