export type BusinessTemplateId =
  | 'restaurant_cafe'
  | 'car_wash'
  | 'salon_spa'
  | 'retail_loyalty'
  | 'custom';

export interface FulfillmentChannelMeta {
  /** Whether this channel makes sense for the business specialty */
  supported: boolean;
  icon: string;
  title: string;
  activeLabel: string;
  inactiveLabel: string;
  description: string;
}

export interface BusinessTemplate {
  id: BusinessTemplateId;
  label: string;
  icon: string;
  description: string;
  /** Default SaaS modules enabled when applying this template */
  defaultModules: {
    orders: boolean;
    bookings: boolean;
    loyalty: boolean;
    pos: boolean;
    kds: boolean;
    drivers: boolean;
    inventory: boolean;
  };
  /** Which module cards are relevant to show in StoreAdmin for this specialty */
  relevantModules: {
    orders: boolean;
    bookings: boolean;
    loyalty: boolean;
    pos: boolean;
    kds: boolean;
    drivers: boolean;
    inventory: boolean;
  };
  /** Default fulfillment toggles when applying this template */
  defaultFulfillment: {
    allow_dine_in: boolean;
    allow_takeaway: boolean;
    allow_delivery: boolean;
  };
  /** Specialty-specific fulfillment channel labels (Admin + Web App) */
  fulfillmentChannels: {
    dine_in: FulfillmentChannelMeta;
    takeaway: FulfillmentChannelMeta;
    delivery: FulfillmentChannelMeta;
  };
  /** Specialty-specific UI copy across StoreAdmin & CustomerWallet */
  copy: {
    catalogTitle: string;
    catalogSubtitle: string;
    catalogSearchPlaceholder: string;
    inventoryTitle: string;
    customItemPresets: string[];
    customItemPlaceholder: string;
    customNotesPlaceholder: string;
  };
}

export const BUSINESS_TEMPLATES: Record<BusinessTemplateId, BusinessTemplate> = {
  restaurant_cafe: {
    id: 'restaurant_cafe',
    label: 'مطاعم وكافيهات',
    icon: '🍽️',
    description: 'منيو طعام ومشروبات، طاولات، شاشة مطبخ KDS، سائقين ومخزون وصفات.',
    defaultModules: {
      orders: true,
      bookings: false,
      loyalty: true,
      pos: true,
      kds: true,
      drivers: true,
      inventory: true,
    },
    relevantModules: {
      orders: true,
      bookings: true,
      loyalty: true,
      pos: true,
      kds: true,
      drivers: true,
      inventory: true,
    },
    defaultFulfillment: {
      allow_dine_in: true,
      allow_takeaway: true,
      allow_delivery: true,
    },
    fulfillmentChannels: {
      dine_in: {
        supported: true,
        icon: '🍽️',
        title: 'تناول محلي (طاولات)',
        activeLabel: 'تناول محلي (طاولات) مفعل',
        inactiveLabel: 'تناول محلي معطل',
        description: 'إتاحة الطلب المباشر من الطاولة أو حجز طاولة مسبق داخل الفرع',
      },
      takeaway: {
        supported: true,
        icon: '🚗',
        title: 'استلام سفري / سيارة',
        activeLabel: 'استلام سفري / سيارة مفعل',
        inactiveLabel: 'استلام سفري معطل',
        description: 'طلب مسبق واستلام مباشر من الكاونتر أو السيارة بدون انتظار',
      },
      delivery: {
        supported: true,
        icon: '🛵',
        title: 'توصيل منازل',
        activeLabel: 'توصيل منازل',
        inactiveLabel: 'توصيل منازل معطل',
        description: 'إتاحة طلبات التوصيل لعنوان العميل عبر أسطول السائقين',
      },
    },
    copy: {
      catalogTitle: 'المنيو والمنتجات',
      catalogSubtitle: 'إدارة أصناف الطعام، المشروبات، والمنتجات مع خيارات التخصيص',
      catalogSearchPlaceholder: 'ابحث عن منتج أو وجبة...',
      inventoryTitle: 'المخزون وتكاليف الوصفات OCR',
      customItemPresets: [
        'رسوم توصيل / خدمة خاصة 🛵',
        'طلب تعديل خاص / إضافة ☕',
        'كيكة أو مناسبة طلب مسبق 🎂',
        'علبة مياه أو مشروب غازي 🥤',
        'صنف تسويقي مؤقت 🏷️',
      ],
      customItemPlaceholder: 'مثال: رسوم تغليف خاص، إضافة نكهة خاصة...',
      customNotesPlaceholder: 'مثال: بدون سكر، حار، تسليم سريع...',
    },
  },

  car_wash: {
    id: 'car_wash',
    label: 'عناية بالسيارات ومغاسل',
    icon: '🚘',
    description: 'خدمات تلميع، نانو، حماية PPF، تظليل، استلام سيارة وخدمة متنقلة بدون مطبخ أو طاولات.',
    defaultModules: {
      orders: true,
      bookings: true,
      loyalty: true,
      pos: true,
      kds: false,
      drivers: false,
      inventory: true,
    },
    relevantModules: {
      orders: true,
      bookings: true,
      loyalty: true,
      pos: true,
      kds: false,
      drivers: true,
      inventory: true,
    },
    defaultFulfillment: {
      allow_dine_in: false,
      allow_takeaway: true,
      allow_delivery: false,
    },
    fulfillmentChannels: {
      dine_in: {
        supported: false,
        icon: '🏢',
        title: 'داخل المركز',
        activeLabel: 'داخل المركز مفعل',
        inactiveLabel: 'داخل المركز معطل',
        description: 'تنفيذ الخدمة للعميل داخل المركز',
      },
      takeaway: {
        supported: true,
        icon: '🚘',
        title: 'تنفيذ داخل المركز',
        activeLabel: 'تنفيذ داخل المركز مفعل',
        inactiveLabel: 'تنفيذ داخل المركز معطل',
        description: 'حضور العميل بالسيارة لتنفيذ الخدمة داخل المركز مباشرة',
      },
      delivery: {
        supported: true,
        icon: '🔑',
        title: 'استلام سيارة / خدمة متنقلة',
        activeLabel: 'استلام سيارة / متنقلة',
        inactiveLabel: 'استلام سيارة / متنقلة معطل',
        description: 'استلام السيارة من موقع العميل وإعادتها أو إرسال فريق متنقل',
      },
    },
    copy: {
      catalogTitle: 'قائمة الخدمات والباقات',
      catalogSubtitle: 'إدارة خدمات العناية بالسيارات، التلميع، الحماية، والباقات مع خيارات الأحجام',
      catalogSearchPlaceholder: 'ابحث عن خدمة أو باقة...',
      inventoryTitle: 'مخزون المواد والمستهلكات',
      customItemPresets: [
        'خدمة تلميع إضافية ✨',
        'إزالة بقع أو روائح صعبة 🧼',
        'استلام وتوصيل سيارة 🔑',
        'رسوم معالجة طلاء خاصة 🛡️',
        'خدمة سريعة مؤقتة 🏷️',
      ],
      customItemPlaceholder: 'مثال: تلميع جنط، إزالة خدش موضعي، معطر خاص...',
      customNotesPlaceholder: 'مثال: نوع السيارة، رقم اللوحة، ملاحظة فنية...',
    },
  },

  salon_spa: {
    id: 'salon_spa',
    label: 'صالونات وعيادات وخدمات',
    icon: '💈',
    description: 'حجوزات المواعيد، المختصين، الخدمات والباقات، الكاشير والولاء بدون مطبخ أو طاولات.',
    defaultModules: {
      orders: true,
      bookings: true,
      loyalty: true,
      pos: true,
      kds: false,
      drivers: false,
      inventory: true,
    },
    relevantModules: {
      orders: true,
      bookings: true,
      loyalty: true,
      pos: true,
      kds: false,
      drivers: false,
      inventory: true,
    },
    defaultFulfillment: {
      allow_dine_in: false,
      allow_takeaway: true,
      allow_delivery: false,
    },
    fulfillmentChannels: {
      dine_in: {
        supported: false,
        icon: '🏢',
        title: 'داخل الفرع',
        activeLabel: 'داخل الفرع مفعل',
        inactiveLabel: 'داخل الفرع معطل',
        description: 'تنفيذ الخدمة داخل الفرع',
      },
      takeaway: {
        supported: true,
        icon: '🗓️',
        title: 'حضور في الفرع',
        activeLabel: 'حضور في الفرع مفعل',
        inactiveLabel: 'حضور في الفرع معطل',
        description: 'تنفيذ الخدمة أو الجلسة عند حضور العميل للفرع',
      },
      delivery: {
        supported: true,
        icon: '🏠',
        title: 'زيارة منزلية',
        activeLabel: 'زيارة منزلية',
        inactiveLabel: 'زيارة منزلية معطل',
        description: 'إرسال المختص لتقديم الخدمة في منزل أو موقع العميل',
      },
    },
    copy: {
      catalogTitle: 'الخدمات والباقات',
      catalogSubtitle: 'إدارة الخدمات العلاجية والتجميلية والباقات مع خيارات المدة والتخصيص',
      catalogSearchPlaceholder: 'ابحث عن خدمة أو باقة...',
      inventoryTitle: 'مخزون المستلزمات والمنتجات',
      customItemPresets: [
        'خدمة عناية إضافية ✨',
        'جلسة سريعة / ترطيب 💆',
        'رسوم زيارة منزلية 🏠',
        'منتج عناية خاص 🧴',
        'عرض مؤقت 🏷️',
      ],
      customItemPlaceholder: 'مثال: جلسة إضافية، ماسك خاص، منتج عناية...',
      customNotesPlaceholder: 'مثال: اسم المختص، وقت مفضل، ملاحظة...',
    },
  },

  retail_loyalty: {
    id: 'retail_loyalty',
    label: 'تجزئة وولاء فقط',
    icon: '🛍️',
    description: 'برنامج الولاء والبطاقات الرقمية ونقاط البيع بدون قوائم طعام أو طاولات.',
    defaultModules: {
      orders: false,
      bookings: false,
      loyalty: true,
      pos: true,
      kds: false,
      drivers: false,
      inventory: false,
    },
    relevantModules: {
      orders: false,
      bookings: false,
      loyalty: true,
      pos: true,
      kds: false,
      drivers: false,
      inventory: true,
    },
    defaultFulfillment: {
      allow_dine_in: false,
      allow_takeaway: true,
      allow_delivery: false,
    },
    fulfillmentChannels: {
      dine_in: {
        supported: false,
        icon: '🏪',
        title: 'داخل المتجر',
        activeLabel: 'داخل المتجر مفعل',
        inactiveLabel: 'داخل المتجر معطل',
        description: 'الشراء المباشر من الفرع',
      },
      takeaway: {
        supported: true,
        icon: '🛍️',
        title: 'استلام من الفرع',
        activeLabel: 'استلام من الفرع مفعل',
        inactiveLabel: 'استلام من الفرع معطل',
        description: 'استلام الطلبات مباشرة من المتجر',
      },
      delivery: {
        supported: true,
        icon: '📦',
        title: 'توصيل وشحن',
        activeLabel: 'توصيل وشحن',
        inactiveLabel: 'توصيل وشحن معطل',
        description: 'توصيل المشتريات لعنوان العميل',
      },
    },
    copy: {
      catalogTitle: 'المنتجات والأصناف',
      catalogSubtitle: 'إدارة منتجات المتجر والأصناف والأسعار',
      catalogSearchPlaceholder: 'ابحث عن منتج أو صنف...',
      inventoryTitle: 'مخزون المنتجات',
      customItemPresets: [
        'رسوم تغليف وهدايا 🎁',
        'رسوم توصيل / شحن 📦',
        'صنف خاص غير مسجل 🛍️',
        'عرض ترويجي مؤقت 🏷️',
      ],
      customItemPlaceholder: 'مثال: تغليف هدية، منتج خاص...',
      customNotesPlaceholder: 'مثال: المقاس، اللون، ملاحظة التسليم...',
    },
  },

  custom: {
    id: 'custom',
    label: 'نموذج مخصص (كامل)',
    icon: '⚙️',
    description: 'تحكم يدوي مرن في كافة الموديولات وقنوات الاستلام دون قيود تخصص.',
    defaultModules: {
      orders: true,
      bookings: true,
      loyalty: true,
      pos: true,
      kds: true,
      drivers: true,
      inventory: true,
    },
    relevantModules: {
      orders: true,
      bookings: true,
      loyalty: true,
      pos: true,
      kds: true,
      drivers: true,
      inventory: true,
    },
    defaultFulfillment: {
      allow_dine_in: true,
      allow_takeaway: true,
      allow_delivery: true,
    },
    fulfillmentChannels: {
      dine_in: {
        supported: true,
        icon: '🍽️',
        title: 'تناول محلي (طاولات)',
        activeLabel: 'تناول محلي (طاولات) مفعل',
        inactiveLabel: 'تناول محلي معطل',
        description: 'إتاحة الطلب المباشر من الطاولة أو حجز طاولة مسبق داخل الفرع',
      },
      takeaway: {
        supported: true,
        icon: '🚗',
        title: 'استلام سفري / سيارة',
        activeLabel: 'استلام سفري / سيارة مفعل',
        inactiveLabel: 'استلام سفري معطل',
        description: 'طلب مسبق واستلام مباشر من الكاونتر أو السيارة بدون انتظار',
      },
      delivery: {
        supported: true,
        icon: '🛵',
        title: 'توصيل منازل',
        activeLabel: 'توصيل منازل',
        inactiveLabel: 'توصيل منازل معطل',
        description: 'إتاحة طلبات التوصيل لعنوان العميل عبر أسطول السائقين',
      },
    },
    copy: {
      catalogTitle: 'المنيو والمنتجات',
      catalogSubtitle: 'إدارة الأصناف والخدمات والمنتجات مع خيارات التخصيص',
      catalogSearchPlaceholder: 'ابحث عن صنف أو خدمة...',
      inventoryTitle: 'المخزون والمواد',
      customItemPresets: [
        'خدمة خاصة / رسوم إضافية ✨',
        'طلب تعديل خاص 🛠️',
        'رسوم توصيل / تنقل 🚗',
        'صنف تسويقي مؤقت 🏷️',
      ],
      customItemPlaceholder: 'مثال: خدمة إضافية، رسوم خاصة...',
      customNotesPlaceholder: 'مثال: تفاصيل التنفيذ أو التسليم...',
    },
  },
};

export const BUSINESS_TEMPLATE_LIST: BusinessTemplate[] = [
  BUSINESS_TEMPLATES.car_wash,
  BUSINESS_TEMPLATES.restaurant_cafe,
  BUSINESS_TEMPLATES.salon_spa,
  BUSINESS_TEMPLATES.retail_loyalty,
  BUSINESS_TEMPLATES.custom,
];

export function getBusinessTemplate(businessType?: string | null): BusinessTemplate {
  if (businessType && businessType in BUSINESS_TEMPLATES) {
    return BUSINESS_TEMPLATES[businessType as BusinessTemplateId];
  }
  return BUSINESS_TEMPLATES.custom;
}
