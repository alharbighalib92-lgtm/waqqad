import { ApplyWizard } from "@fasily/applicant";
import { config } from "../config";

export default function Screen() {
  return <ApplyWizard config={config} />;
}
