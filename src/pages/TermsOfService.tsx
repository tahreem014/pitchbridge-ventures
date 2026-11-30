import { LegalDocumentPage } from "@/components/legal/LegalDocumentPage";

// Public: readable without signing in, linked from the sign-in and signup screens.
const TermsOfService = () => <LegalDocumentPage document="terms_of_service" />;
export default TermsOfService;
