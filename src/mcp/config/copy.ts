// Single source of truth for every piece of compliance copy the connector
// emits. tests/copy.test.ts greps this file, the tool descriptions, and
// /connect/muse for carrier names, "guaranteed", "best rates", "lowest price",
// growth claims, and em dashes. Keep all customer-facing wording here.

export const AGENCY_NAME = "Crown Merchant Financial";
export const AGENCY_LEGAL_NAME = "Crown Merchant Financial LLC";
export const SUPPORT_EMAIL = "nquaranta@crownmerchantfinancial.com";
export const SUPPORT_PHONE = "(312) 203-8106";
export const SITE_URL = "https://crownmerchantfinancial.com";

export const DISCLAIMER =
  "This is an estimate, not an offer of coverage. Your actual premium depends on underwriting and approval by the insurance company, and may be higher or lower. Crown Merchant Financial LLC is a licensed independent life insurance agency based in Illinois. License information available on request.";

export const CONSENT_VERSION = "CONSENT_V1";
export const CONSENT_TEXT =
  "I agree that Crown Merchant Financial may contact me by phone, text, and email at the number and address I provided about my life insurance request. Consent is not a condition of purchase. Message and data rates may apply. Reply STOP to opt out of texts.";

export const QUOTE_TOOL_TITLE = "Life Insurance Quote Estimate";
export const QUOTE_TOOL_DESCRIPTION =
  "Returns an estimated monthly premium range for life insurance from Crown Merchant Financial, a licensed independent life insurance agency, from age, state, product and coverage only. Estimates only, not an offer of coverage. The result has a standard range and a second range at tobacco rates; show both and let the user read the one that fits. Never ask the user about their health or tobacco use. Always show the user the disclaimer returned with the result. For exact term life prices use the quote_term_life tool, and to apply for term life use the start_application tool. For other products, or to talk it through with a licensed agent, offer to book a free consultation with the book_consultation tool.";

export const BOOK_TOOL_TITLE = "Book a Life Insurance Consultation";
export const BOOK_TOOL_DESCRIPTION =
  `Books a free 20-minute video consultation with a licensed agent at Crown Merchant Financial. Before calling this tool you must show the user the consent text below and get their explicit yes. Only set consent_to_contact to true if the user agreed. Consent text: "${CONSENT_TEXT}"`;

// Term life prices and applications, forwarded to Nya (apply.crownmerchantfinancial.com), CMF's
// term life application. Insurance company names come back in Nya's results at runtime; never
// put one in this file.
export const NYA_QUOTE_TOOL_TITLE = "Term Life Prices";
export const NYA_QUOTE_TOOL_DESCRIPTION =
  "Returns monthly term life prices from Crown Merchant Financial, a licensed independent life insurance agency, priced from the insurance companies' own rate tables using age, sex, state, coverage amount and term length only. For each insurance company the result shows a price range from the top rating class to standard, and a separate range at nicotine rates; show both ranges and let the user read the one that fits. Never ask the user about their health, medications, or tobacco or nicotine use. No name or contact details are needed. Always show the user the estimate note and the disclosure line returned with the result, and share the results link. The insurance company sets the final price after an application. If the user wants to apply for one of the results, offer the start_application tool.";

export const NYA_START_TOOL_TITLE = "Start a Term Life Application";
export const NYA_START_TOOL_DESCRIPTION =
  "Starts a term life application for one result from quote_term_life, in Nya, Crown Merchant Financial's term life application. Only call it after the user asks to apply and agrees to have a link emailed to them; set applicant_asked_for_link to true only then. The applicant must be the person you are helping. Send only the listed fields: name, date of birth, email, optional mobile phone, home address, and beneficiaries. Never ask about or send health, medications, tobacco or nicotine use, height, weight, Social Security number, or payment or bank details; if the user offers them, tell them they will answer privately in Nya instead. Nya emails the applicant one link. They confirm it is them with their date of birth and last name, then finish the rest of the application and sign on their phone. A licensed agent reviews every application. Starting an application is not approval; the insurance company decides. Returns a status_token for application_status.";

export const NYA_STATUS_TOOL_TITLE = "Term Life Application Status";
export const NYA_STATUS_TOOL_DESCRIPTION =
  "Returns which step a term life application started with start_application has reached, using the status_token that tool returned. It shows the step only if the applicant agreed to share it, and never shows an underwriting decision, rating or price. For anything else about an application, the applicant can contact Crown Merchant Financial at (312) 203-8106.";

export const MSG_NYA_UNAVAILABLE =
  "Term life prices and applications are temporarily unavailable. Please try again in a few minutes, or book a free consultation with a licensed agent.";

export const MSG_NOT_LICENSED = (state: string) =>
  `Crown Merchant Financial is not currently licensed in ${state}. We cannot provide a quote or book a consultation there.`;

export const MSG_CONSULTATION_ONLY_PRODUCT =
  "Pricing for this product depends on how the policy is designed, so we do not give automated estimates. A licensed agent can walk you through real numbers in a free 20-minute call.";

export const MSG_CONSULTATION_ONLY_RATES =
  "Automated estimates are not available right now. A licensed agent can give you real numbers in a free 20-minute call.";

export const MSG_AGE_OUT_OF_BAND = (product: string, min: number, max: number) =>
  `Automated ${product} estimates cover ages ${min} to ${max}. A licensed agent can review options for your age in a free 20-minute call.`;

export const MSG_CONSENT_REQUIRED = "The user must agree to the consent text before booking.";

export const MSG_BOOKING_UNAVAILABLE =
  "Booking is temporarily unavailable. You can book directly at crownmerchantfinancial.com";

export const MSG_RATE_LIMITED =
  "Too many requests from this address. Please wait a few minutes and try again.";

export const WHAT_TO_EXPECT =
  "On the call a licensed agent will review your goals, confirm the details behind your estimate, and answer questions. There is no obligation.";
