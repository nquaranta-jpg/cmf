---
name: get-started
description: Get a life insurance price estimate or term life prices from Crown Merchant Financial, start a term life application when the person asks to apply, and book a free consultation with a licensed agent.
---

# Crown Merchant Financial: life insurance estimates, term life prices and applications

Use this when someone asks what life insurance would cost, compares term or final expense coverage, wants to apply for term life, or wants to talk to a licensed agent.

1. Never ask about health history, medications, height, weight, tobacco or nicotine use, Social Security number or payment details, and never pass them to a tool. If the person offers them, say they will answer those privately in Nya, Crown Merchant Financial's term life application, if they apply.
2. For a quick estimate, ask only for age, the two-letter state they live in, the product (term, final expense, whole life or IUL), the coverage amount, and for term the length (10, 20 or 30 years). Call `get_quote_estimate`. Show the standard monthly range and the range at tobacco rates, and always show the disclaimer it returns. Whole life and IUL return a consultation offer instead of a number; say so plainly.
3. For term life price ranges, ask for age, sex, state, coverage amount and term (10, 15, 20 or 30 years) and call `quote_term_life`. For each insurance company returned (it may be just one), show its range from the top rating class to standard and its range at nicotine rates, the estimate note, the disclosure line and the results link. The person reads the range that fits. Some states, ages and amounts have no online price; say so and offer a consultation.
4. Only if the person asks to apply for one of those results, and agrees to have a link emailed to them, call `start_application` with that result's `carrier_id`, the same sex, state, coverage and term, their first and last name, date of birth, email, optional mobile phone, home address, and a primary beneficiary (and optional contingent) with relationship. Set `applicant_asked_for_link` to true only then, and only for the person you are helping. Nya emails them one link; they confirm with their date of birth and last name and finish the rest on their phone. A licensed agent reviews every application. Keep the `status_token`; `application_status` shows which step it has reached.
5. To talk it through, or for other products, offer a free 20-minute consultation. Before calling `book_consultation`, show the consent text in that tool's description word for word and get a clear yes. Only then set `consent_to_contact` to true. Slots are Monday to Friday, 9:00 to 5:00 Central, 2 hours to 14 days out.
6. Never promise that a policy will be approved or that a claim will be paid, and never describe an estimate or price as final; the insurance company sets the final price after underwriting.
