// Subset of the real Categories tab (ids/groups/aliases), plus v1.0 additions from TECH_SPEC §4.
module.exports = [
  { id: 'food', group: 'Living', name: 'Food', type: 'expense', default_nature: '', aliases: 'makan, minum, kopi, jajan, lunch, dinner, breakfast, groceries, sembako, alfamart, indomaret, mcd, kfc, starbucks, coffee, coffe, tomoro, kopi kenangan, bakmi, bakso, steak', active: true },
  { id: 'kuota-pulsa', group: 'Living', name: 'Kuota / Pulsa', type: 'expense', default_nature: 'need', aliases: 'kuota, pulsa, paket data, internet, wifi, token listrik, pln', active: true },
  { id: 'transport-ojol-bensin', group: 'Transport', name: 'Transport / ojol / bensin', type: 'expense', default_nature: 'need', aliases: 'gojek, grab, ojol, bensin, pertalite, pertamax, tol, krl, mrt, pertamina, spbu, shell', active: true },
  { id: 'parking-pakogah', group: 'Transport', name: 'Parking / PakOgah', type: 'expense', default_nature: 'need', aliases: 'parkir, pakogah, parking', active: true },
  { id: 'barber-selfcare', group: 'Personal', name: 'Barber / selfcare', type: 'expense', default_nature: '', aliases: 'barber, potong rambut, cukur, skincare', active: true },
  { id: 'sport', group: 'Lifestyle', name: 'Sport', type: 'expense', default_nature: '', aliases: 'gym, futsal, badminton, olahraga', active: true },
  { id: 'game', group: 'Lifestyle', name: 'Game', type: 'expense', default_nature: 'want', aliases: 'game, steam', active: true },
  { id: 'others', group: 'Other', name: 'Others', type: 'expense', default_nature: '', aliases: 'lain-lain, misc, other', active: true },
  { id: 'e-wallet-top-up', group: 'Other', name: 'E-wallet top-up', type: 'expense', default_nature: '', aliases: 'topup, top up, gopay, ovo, dana, shopeepay, isi saldo', active: true },
  { id: 'bank-fee', group: 'System', name: 'Bank fee', type: 'expense', default_nature: 'need', aliases: 'biaya admin, admin fee, bank fee, biaya transfer, biaya atm', active: true },
  { id: 'unrecorded-cash', group: 'System', name: 'Unrecorded cash', type: 'both', default_nature: '', aliases: '', active: true },
  { id: 'income-salary', group: 'Income', name: 'Salary', type: 'income', default_nature: '', aliases: 'gaji, salary, payroll', active: true },
  { id: 'income-others', group: 'Income', name: 'Others', type: 'income', default_nature: '', aliases: 'lain-lain, misc, other income', active: true },
  { id: 'income-ewallet-withdraw', group: 'Income', name: 'E-wallet withdraw', type: 'income', default_nature: '', aliases: 'tarik saldo, withdraw gopay, withdraw shopeepay', active: true },
  { id: 'income-cash', group: 'Income', name: 'Cash', type: 'income', default_nature: '', aliases: 'cash', active: false },
];
