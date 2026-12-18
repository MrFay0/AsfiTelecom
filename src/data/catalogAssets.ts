import fastChargerImg from '../assets/images/product_fast_charger_1797569489492.jpg';
import wirelessEarphonesImg from '../assets/images/product_wireless_earphones_1797569491872.jpg';
import memoryCardImg from '../assets/images/product_memory_card_1797569494775.jpg';
import phoneBatteryImg from '../assets/images/product_phone_battery_1797569489323.jpg';
import simPacksImg from '../assets/images/product_sim_packs_1797569490751.jpg';
import type { Product, RepairService } from '../types';

export const SHOP_BANNER_IMAGE = `${import.meta.env.BASE_URL}assets/aistudio/IMG_20261217_172906_577_db63089f.jpg`;

export const IMAGE_MAP: Record<string, string> = {
  'key:fast_charger': fastChargerImg,
  'key:earphones': wirelessEarphonesImg,
  'key:memory_card': memoryCardImg,
  'key:battery': phoneBatteryImg,
  'key:sim_packs': simPacksImg,
  'key:accessories': fastChargerImg,
};

export function resolveProductImage(imageUrl: string): string | null {
  if (!imageUrl) return null;
  if (IMAGE_MAP[imageUrl]) return IMAGE_MAP[imageUrl];
  if (imageUrl.startsWith('/') || imageUrl.startsWith('http')) return imageUrl;
  return null;
}

export const STARTER_PRODUCTS: Omit<Product, 'createdAt' | 'updatedAt'>[] = [
  {
    id: 'prod-fast-charger-33w',
    nameEn: '33W USB-C Fast Charger & Braided Cable',
    nameBn: '৩৩ ওয়াট ফাস্ট চার্জার ও টাইপ-সি ক্যাবল',
    category: 'chargers',
    descriptionEn: 'Safe high-speed PD wall adapter with durable 1m braided Type-C cable and surge protection.',
    descriptionBn: 'সুরক্ষিত হাই-স্পিড চার্জার এডাপ্টার এবং টেকসই ব্রেইডেড টাইপ-সি ক্যাবল।',
    price: 650,
    costPrice: 440,
    stock: 18,
    imageUrl: 'key:fast_charger',
    active: true,
  },
  {
    id: 'prod-tws-earbuds',
    nameEn: 'Wireless Earbuds & Hands-Free Audio',
    nameBn: 'ওয়্যারলেস ইয়ারবাডস ও হেডফোন',
    category: 'headphones',
    descriptionEn: 'Clear call mic, deep bass acoustic drivers, and pocket charging case for daily use.',
    descriptionBn: 'স্পষ্ট ভয়েস কল, ডিপ বেস এবং লং ব্যাকআপ চার্জিং কেসসহ হেডফোন।',
    price: 950,
    costPrice: 680,
    stock: 12,
    imageUrl: 'key:earphones',
    active: true,
  },
  {
    id: 'prod-microsd-64gb',
    nameEn: '64GB High-Speed MicroSD Memory Card',
    nameBn: '৬৪ জিবি হাই-স্পিড মেমোরি কার্ড',
    category: 'memory_cards',
    descriptionEn: 'Class 10 UHS-I microSDXC card with SD adapter for smartphones, cameras, and MP3 players.',
    descriptionBn: 'স্মার্টফোন ও বাটন ফোনের জন্য ক্লাস-১০ হাই-স্পিড ৬৪ জিবি মেমোরি কার্ড।',
    price: 550,
    costPrice: 390,
    stock: 25,
    imageUrl: 'key:memory_card',
    active: true,
  },
  {
    id: 'prod-liion-battery',
    nameEn: 'Original Grade Smartphone Replacement Battery',
    nameBn: 'অরিজিনাল গ্রেড মোবাইল ব্যাটারি',
    category: 'batteries',
    descriptionEn: 'Tested lithium-ion replacement battery (Samsung, Xiaomi, Realme, Vivo, Oppo) with warranty.',
    descriptionBn: 'স্যামসাং, শাওমি, রিয়েলমি, ভিভো ও অপো ফোনের পরীক্ষিত লিথিয়াম ব্যাটারি।',
    price: 850,
    costPrice: 580,
    stock: 15,
    imageUrl: 'key:battery',
    active: true,
  },
  {
    id: 'prod-sim-minute-mb',
    nameEn: 'All-SIM Minute & MB Bundle Card (GP / Robi / BL)',
    nameBn: 'সকল সিমের মিনিট ও এমবি কার্ড',
    category: 'sim_cards',
    descriptionEn: 'Instant top-up, minute bundles, and high-value internet MB cards for Grameenphone, Robi, Banglalink & Airtel.',
    descriptionBn: 'গ্রামীণফোন, রবি, বাংলালিংক ও এয়ারটেল সিমের মিনিট ও ইন্টারনেট এমবি প্যাকেজ কার্ড।',
    price: 199,
    costPrice: 185,
    stock: 60,
    imageUrl: 'key:sim_packs',
    active: true,
  },
  {
    id: 'prod-braided-cable-glass',
    nameEn: 'Fast Charging Cable & 9H Gorilla Glass Pack',
    nameBn: 'ফাস্ট চার্জিং ক্যাবল ও গ্লাস প্রোটেক্টর',
    category: 'accessories',
    descriptionEn: 'Reinforced Type-C / Micro-USB cable bundled with edge-to-edge tempered screen glass.',
    descriptionBn: 'মজবুত চার্জিং ক্যাবল এবং স্ক্রিন প্রোটেক্টর গ্লাস কম্বো।',
    price: 280,
    costPrice: 150,
    stock: 34,
    imageUrl: 'key:accessories',
    active: true,
  },
];

export const STARTER_SERVICES: Omit<RepairService, 'createdAt' | 'updatedAt'>[] = [
  {
    id: 'srv-display-touch',
    titleEn: 'Display & Touch Screen Replacement',
    titleBn: 'ডিসপ্লে ও টাচ স্ক্রিন পরিবর্তন',
    category: 'display',
    descriptionEn: 'Precision LCD/AMOLED assembly swap with dust-free sealing and full touch calibration.',
    descriptionBn: 'অরিজিনাল মানের এলসিডি/অ্যামোলেড ডিসপ্লে ও টাচ স্ক্রিন নিখুঁতভাবে পরিবর্তন।',
    estimatedPrice: 1800,
    turnaroundEn: '1–2 Hours',
    turnaroundBn: '১–২ ঘণ্টা',
    active: true,
  },
  {
    id: 'srv-micro-soldering',
    titleEn: 'Motherboard IC & Microscope Micro-Soldering',
    titleBn: 'মাদারবোর্ড আইসি ও মাইক্রো-সোল্ডারিং',
    category: 'motherboard',
    descriptionEn: 'Dead phone recovery, water damage cleaning, power IC, and network IC repair under stereo microscope.',
    descriptionBn: 'ডেড ফোন সচল করা, পানি পড়া ফোন পরিষ্কার, পাওয়ার ও নেটওয়ার্ক আইসি রিপেয়ার।',
    estimatedPrice: 1200,
    turnaroundEn: 'Same Day',
    turnaroundBn: 'একই দিনে',
    active: true,
  },
  {
    id: 'srv-charging-port',
    titleEn: 'Charging Port & Logic Flex Repair',
    titleBn: 'চার্জিং পোর্ট ও পিন পরিবর্তন',
    category: 'charging',
    descriptionEn: 'Replace loose or damaged Type-C / Micro-USB charging jacks with fast-charge voltage testing.',
    descriptionBn: 'নষ্ট চার্জিং পিন, টাইপ-সি পোর্ট পরিবর্তন এবং ভোল্টেজ চেকিং।',
    estimatedPrice: 350,
    turnaroundEn: '45 Mins',
    turnaroundBn: '৪৫ মিনিট',
    active: true,
  },
  {
    id: 'srv-battery-swap',
    titleEn: 'Battery Replacement & Calibration',
    titleBn: 'মোবাইল ব্যাটারি পরিবর্তন',
    category: 'battery',
    descriptionEn: 'Safe swollen battery removal and fresh high-backup battery installation.',
    descriptionBn: 'ফুলে যাওয়া বা চার্জ না থাকা পুরনো ব্যাটারি সরিয়ে নতুন ব্যাটারি সংযোজন।',
    estimatedPrice: 900,
    turnaroundEn: '30 Mins',
    turnaroundBn: '৩০ মিনিট',
    active: true,
  },
  {
    id: 'srv-software-unlock',
    titleEn: 'Software Flashing & Pattern Unlock',
    titleBn: 'সফটওয়্যার ফ্ল্যাশ ও লক খোলা',
    category: 'software',
    descriptionEn: 'Official firmware flashing, bootloop fix, and authorized device reset.',
    descriptionBn: 'হ্যাং বা বুটলুপ ঠিক করা, অফিসিয়াল সফটওয়্যার ও লক খোলা।',
    estimatedPrice: 400,
    turnaroundEn: '1 Hour',
    turnaroundBn: '১ ঘণ্টা',
    active: true,
  },
  {
    id: 'srv-audio-speaker',
    titleEn: 'Ear Speaker, Ringer & Microphone Repair',
    titleBn: 'স্পিকার, রিংগার ও মাইক্রোফোন মেরামত',
    category: 'audio',
    descriptionEn: 'Restore crisp call audio, clear microphone pickup, and loudspeaker output.',
    descriptionBn: 'কথা অস্পষ্ট শোনা, মাইক বা লাউড স্পিকারের সমস্যা সমাধান।',
    estimatedPrice: 350,
    turnaroundEn: '45 Mins',
    turnaroundBn: '৪৫ মিনিট',
    active: true,
  },
];
