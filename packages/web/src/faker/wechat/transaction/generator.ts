import { customAlphabet } from "nanoid";
function digits(length: number) {
	return customAlphabet("0123456789", length)();
}

import { BANK_LIST } from ".";

export function randomTransactionCode(type: string) {
	switch (type) {
		case "qr-transfer":
			return `10001${digits(27)}`;
		case "pay-reward":
			return `10001${digits(31)}`;
		case "transfer":
			return `10005${digits(27)}`;
		case "red-packet":
			return `100003${digits(30)}`;
		case "red-packet-merchant":
			return `100003${digits(27)}`;
		case "credit-card-repayments":
			return `420000${digits(22)}`;
		case "credit-card-repayments-merchant":
			return `180000814${digits(19)}`;
		default:
			return "";
	}
}

export function randomCreditCardNumber() {
	return digits(16);
}

export function randomLast4CreditCardNumber() {
	return digits(4);
}

export function randomPaymentMethod({
	withCardType = true,
	withLast4CardNumber = true,
	cardType = "储蓄卡",
} = {}) {
	const bank = BANK_LIST[Math.floor(Math.random() * BANK_LIST.length)];
	const last4CardNumber = randomLast4CreditCardNumber();
	return `${bank}${withCardType ? cardType : ""}${
		withLast4CardNumber ? `(${last4CardNumber})` : ""
	}`;
}

export function randomCreditCardName() {
	return `${BANK_LIST[Math.floor(Math.random() * BANK_LIST.length)]}信用卡`;
}
