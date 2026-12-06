import { HashRouter, Navigate, Route, Routes } from "react-router-dom";
import { DesktopAppInner } from "@/desktop/desktop-app";
import { MobileAppInner } from "@/mobile/mobile-app";
import { useBreakpointContext } from "@/common/components/common/breakpoint-provider";
import { RequirementReviewPage } from "@/common/features/requirement-review";

function ExpertDiscussion() {
  const { isMobile } = useBreakpointContext();
  return isMobile ? <MobileAppInner /> : <DesktopAppInner />;
}

export const App = () => (
  <HashRouter>
    <Routes>
      <Route path="/" element={<Navigate to="/review" replace />} />
      <Route path="/review" element={<RequirementReviewPage />} />
      <Route path="*" element={<ExpertDiscussion />} />
    </Routes>
  </HashRouter>
);
