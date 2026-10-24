import { LanguageSelect } from "../../i18n/language-select";
import { Text } from "../../i18n/text";
import { AlertCircle, ArrowRight, BarChart3, Boxes, Building2, Lock, Store } from "lucide-react";

export function LoginScreen() {
  return <main className="login-page">
    <section className="login-shell" aria-labelledby="login-title">
      <aside className="login-story">
        <div className="login-story-inner">
          <div className="login-brand" aria-label="StockSense">
            <img className="login-brand-mark" src="/brand/stocksense-mark.svg" alt="" width={48} height={48} />
            <div>
              <span className="login-brand-name"><span>Stock</span><strong>Sense</strong></span>
              <span className="login-brand-tagline">SMART INVENTORY DECISIONS</span>
            </div>
          </div>

          <div className="login-story-copy">
            <h1 id="login-title"><Text value="Deep insight" /><br /><Text value="Inventory clarity" /></h1>
            <p className="login-story-lead"><Text value="Decisions with discipline" /></p>
          </div>

          <ul className="login-benefits">
            <li><span className="login-benefit-icon"><BarChart3 aria-hidden="true" size={27} /></span><span><strong><Text value="Precise analysis" /></strong><small><Text value="Predict demand with AI" /></small></span></li>
            <li><span className="login-benefit-icon"><Boxes aria-hidden="true" size={27} /></span><span><strong><Text value="Lower cost and waste" /></strong><small><Text value="Manage inventory efficiently" /></small></span></li>
            <li><span className="login-benefit-icon"><Store aria-hidden="true" size={27} /></span><span><strong><Text value="Multi-branch ready" /></strong><small><Text value="See your organization in real time" /></small></span></li>
          </ul>

          <div className="login-illustration" aria-hidden="true">
            <div className="login-chart-card">
              <div className="login-chart-grid"><i /><i /><i /><i /></div>
              <svg className="login-chart-line" viewBox="0 0 360 190" preserveAspectRatio="none">
                <path d="M8 166 C42 158, 48 124, 78 132 S115 96, 139 112 S169 149, 194 103 S227 84, 249 96 S274 42, 302 65 S327 24, 352 12" fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round" />
                <path d="M8 166 C42 158, 48 124, 78 132 S115 96, 139 112 S169 149, 194 103 S227 84, 249 96 S274 42, 302 65 S327 24, 352 12 L352 190 L8 190 Z" fill="url(#loginChartFill)" opacity=".26" />
                <defs><linearGradient id="loginChartFill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#22c391" /><stop offset="1" stopColor="#22c391" stopOpacity="0" /></linearGradient></defs>
              </svg>
              <div className="login-chart-bars"><i /><i /><i /><i /><i /><i /></div>
            </div>
            <div className="login-data-card login-data-card-product"><span className="login-data-cube"><Boxes size={26} /></span><span><i /><i /><i /></span></div>
            <div className="login-data-card login-data-card-level"><small>Stock Level</small><strong>↗ 12%</strong></div>
          </div>
        </div>
      </aside>

      <section className="login-action" aria-label="Sign in">
        <LanguageSelect />
        <div className="login-action-content">
          <div className="login-action-brand" aria-hidden="true">
            <img className="login-action-mark" src="/brand/stocksense-mark.svg" alt="" width={112} height={112} />
            <span className="login-action-name"><span>Stock</span><strong>Sense</strong></span>
            <span className="login-action-tagline">SMART INVENTORY DECISIONS</span>
          </div>

          <div className="notice login-notice" role="status"><AlertCircle aria-hidden="true" size={30} /><p><Text value="Use your organization's secure identity connection. If sign-in is unavailable, contact an administrator." /></p></div>

          <a className="button login-primary" href="/auth/login"><Lock aria-hidden="true" size={23} /><span><Text value="Sign in securely" /></span><ArrowRight aria-hidden="true" size={25} /></a>

          <div className="login-divider" aria-hidden="true"><span /><span><Text value="or" /></span><span /></div>

          <a className="login-secondary" href="mailto:title.thirawat.dev@gmail.com"><Building2 aria-hidden="true" size={25} /><span><Text value="Contact administrator" /></span><ArrowRight aria-hidden="true" size={24} /></a>
        </div>
      </section>
    </section>
  </main>;
}
