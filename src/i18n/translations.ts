export type Language = 'en' | 'hi';

export const translations = {
  en: {
    // ── Greetings ──────────────────────────────────────────────────────────────
    goodMorning: 'Good morning',
    goodAfternoon: 'Good afternoon',
    goodEvening: 'Good evening',
    goodNight: 'Good night',

    // ── Tab bar ────────────────────────────────────────────────────────────────
    tabDashboard: 'Dashboard',
    tabAlerts: 'Alerts',
    tabSettings: 'Settings',
    tabHome: 'Home',

    // ── Common actions ─────────────────────────────────────────────────────────
    save: 'Save',
    cancel: 'Cancel',
    delete: 'Delete',
    submit: 'Submit',
    edit: 'Edit',
    close: 'Close',
    confirm: 'Confirm',
    loading: 'Loading…',
    refresh: 'Refresh',
    noData: 'No data available',
    error: 'Something went wrong',

    // ── Dashboard ──────────────────────────────────────────────────────────────
    revenue: 'Revenue',

    // ── Quick actions ──────────────────────────────────────────────────────────
    quickActions: 'Quick Actions',
    camera: 'Camera',
    takePhotos: 'Take photos',
    inventory: 'Inventory',
    checkStock: 'Check stock',
    expenses: 'Expenses',
    logExpense: 'Log expense',
    wastage: 'Wastage',
    logWastage: 'Log wastage',

    today: 'Today',
    yesterday: 'Yesterday',
    pending: 'Pending',
    missed: 'Missed',

    // ── Income card ────────────────────────────────────────────────────────────
    monthlyEarnings: "This Month's Earnings",
    totalPay: 'Total',

    // ── Admin Dashboard ────────────────────────────────────────────────────────
    noPerformanceData: 'No performance data yet for this period',
    thisWeek: '7 Days',
    thisMonth: '30 Days',
    billsTotal: 'Bills',
    revenueTotal: 'Revenue',

    // ── Notifications ──────────────────────────────────────────────────────────
    notifications: 'Notifications',
    allFilter: 'All',
    unreadFilter: 'Unread',
    stockFilter: 'Stock',
    markAllRead: 'Mark all read',
    noNotifications: 'All clear — no notifications',
    justNow: 'just now',
    minutesAgo: 'min ago',
    hoursAgo: 'hr ago',
    daysAgo: 'day ago',

    // ── Settings ──────────────────────────────────────────────────────────────
    language: 'Language',
    languageSub: 'App display language',
    english: 'English',
    hindi: 'Hindi',
    security: 'SECURITY',
    changePassword: 'Change Password',
    currentPassword: 'Current password',
    newPassword: 'New password',
    confirmPassword: 'Confirm new password',
    updatePassword: 'Update Password',
    notificationsSection: 'NOTIFICATIONS',
    pushNotifications: 'Push Notifications',
    pushNotificationsSub: 'Receive alerts and reminders',
    accountSection: 'ACCOUNT',
    aboutSection: 'ABOUT',
    signOut: 'Sign Out',
    signOutConfirm: 'You will need to sign back in to access the app.',
    editProfile: 'Edit Profile',
    changePhoto: 'Change Photo',
    takePhoto: 'Take Photo',
    chooseFromGallery: 'Choose from Gallery',
    displayName: 'Display Name',
    saveChanges: 'Save Changes',

    // ── Screen titles (header bars) ────────────────────────────────────────────
    screenInventory: 'Inventory',
    screenAnalytics: 'Analytics',
    screenExpenses: 'Expenses',
    screenWastage: 'Wastage Log',
    screenPnL: 'P&L Report',
    screenAttendance: 'Attendance',
    screenPayroll: 'Payroll',
    screenMyAttendance: 'My Attendance',

    // ── Tip ───────────────────────────────────────────────────────────────────
    dailyTip: 'Daily tip',
    tipText: 'Raise a bill for every sale — the day-close checks your cash against the bills, so an unbilled sale shows up as a shortfall.',

    // ── Offline / cache ────────────────────────────────────────────────────────
    cachedData: 'Showing cached data',

    // ── Counter sale / bills ──────────────────────────────────────────────────
    addShopClosingPhoto: 'Add shutter closing photo',
    addShopClosingPhotoSub: 'Optional — capture it when you close the shop',
    shopClosingPhotoAdded: 'Shutter closing photo added',
    counterSale: 'Counter Sale',
    newSale: 'New sale',
    printBill: 'Print / Save as PDF',
    sendToCustomer: 'Send to customer',
    outstanding: 'Outstanding',
  },

  hi: {
    // ── Greetings ──────────────────────────────────────────────────────────────
    goodMorning: 'सुप्रभात',
    goodAfternoon: 'शुभ दोपहर',
    goodEvening: 'शुभ संध्या',
    goodNight: 'शुभ रात्रि',

    // ── Tab bar ────────────────────────────────────────────────────────────────
    tabDashboard: 'डैशबोर्ड',
    tabAlerts: 'अलर्ट',
    tabSettings: 'सेटिंग',
    tabHome: 'होम',

    // ── Common actions ─────────────────────────────────────────────────────────
    save: 'सहेजें',
    cancel: 'रद्द करें',
    delete: 'हटाएं',
    submit: 'जमा करें',
    edit: 'संपादित करें',
    close: 'बंद करें',
    confirm: 'पुष्टि करें',
    loading: 'लोड हो रहा है…',
    refresh: 'ताज़ा करें',
    noData: 'कोई डेटा उपलब्ध नहीं',
    error: 'कुछ गलत हुआ',

    // ── Dashboard ──────────────────────────────────────────────────────────────
    revenue: 'कमाई',

    // ── Quick actions ──────────────────────────────────────────────────────────
    quickActions: 'त्वरित कार्य',
    camera: 'कैमरा',
    takePhotos: 'फोटो लें',
    inventory: 'स्टॉक',
    checkStock: 'स्टॉक देखें',
    expenses: 'खर्च',
    logExpense: 'खर्च दर्ज करें',
    wastage: 'बर्बादी',
    logWastage: 'बर्बादी दर्ज करें',

    today: 'आज',
    yesterday: 'कल',
    pending: 'बाकी है',
    missed: 'छूट गई',

    // ── Income card ────────────────────────────────────────────────────────────
    monthlyEarnings: 'इस महीने की कमाई',
    totalPay: 'कुल',

    // ── Admin Dashboard ────────────────────────────────────────────────────────
    noPerformanceData: 'इस अवधि के लिए कोई प्रदर्शन डेटा नहीं',
    thisWeek: '7 दिन',
    thisMonth: '30 दिन',
    billsTotal: 'बिल',
    revenueTotal: 'कमाई',

    // ── Notifications ──────────────────────────────────────────────────────────
    notifications: 'सूचनाएं',
    allFilter: 'सभी',
    unreadFilter: 'अपठित',
    stockFilter: 'स्टॉक',
    markAllRead: 'सभी पढ़ा हुआ करें',
    noNotifications: 'सब ठीक है — कोई सूचना नहीं',
    justNow: 'अभी',
    minutesAgo: 'मिनट पहले',
    hoursAgo: 'घंटे पहले',
    daysAgo: 'दिन पहले',

    // ── Settings ──────────────────────────────────────────────────────────────
    language: 'भाषा',
    languageSub: 'ऐप की भाषा',
    english: 'अंग्रेज़ी',
    hindi: 'हिंदी',
    security: 'सुरक्षा',
    changePassword: 'पासवर्ड बदलें',
    currentPassword: 'वर्तमान पासवर्ड',
    newPassword: 'नया पासवर्ड',
    confirmPassword: 'नया पासवर्ड दोबारा',
    updatePassword: 'पासवर्ड अपडेट करें',
    notificationsSection: 'सूचनाएं',
    pushNotifications: 'पुश नोटिफिकेशन',
    pushNotificationsSub: 'अलर्ट और रिमाइंडर पाएं',
    accountSection: 'खाता',
    aboutSection: 'के बारे में',
    signOut: 'साइन आउट',
    signOutConfirm: 'ऐप में वापस आने के लिए दोबारा लॉगिन करना होगा।',
    editProfile: 'प्रोफ़ाइल संपादित करें',
    changePhoto: 'फ़ोटो बदलें',
    takePhoto: 'फ़ोटो लें',
    chooseFromGallery: 'गैलरी से चुनें',
    displayName: 'नाम',
    saveChanges: 'सहेजें',

    // ── Screen titles ──────────────────────────────────────────────────────────
    screenInventory: 'स्टॉक',
    screenAnalytics: 'विश्लेषण',
    screenExpenses: 'खर्च',
    screenWastage: 'बर्बादी लॉग',
    screenPnL: 'लाभ-हानि रिपोर्ट',
    screenAttendance: 'उपस्थिति',
    screenPayroll: 'वेतन',
    screenMyAttendance: 'मेरी उपस्थिति',

    // ── Tip ───────────────────────────────────────────────────────────────────
    dailyTip: 'दिन की सलाह',
    tipText: 'हर बिक्री का बिल बनाएं — दिन के अंत में नकद का मिलान बिलों से होता है, बिना बिल की बिक्री कमी के रूप में दिखेगी।',

    // ── Offline / cache ────────────────────────────────────────────────────────
    cachedData: 'कैश डेटा दिखाया जा रहा है',

    // ── Counter sale / bills ──────────────────────────────────────────────────
    addShopClosingPhoto: 'दुकान बंद करने की फोटो जोड़ें',
    addShopClosingPhotoSub: 'वैकल्पिक — दुकान बंद करते समय खींचें',
    shopClosingPhotoAdded: 'दुकान बंद करने की फोटो जुड़ गई',
    counterSale: 'काउंटर बिक्री',
    newSale: 'नई बिक्री',
    printBill: 'प्रिंट / PDF सेव करें',
    sendToCustomer: 'ग्राहक को भेजें',
    outstanding: 'बकाया',
  },
} as const;

export type TranslationKey = keyof typeof translations.en;
