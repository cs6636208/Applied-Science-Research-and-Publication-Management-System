"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUp, Building2, ExternalLink, MapPin, Phone } from "lucide-react";

export default function Footer() {
  const [showScrollTop, setShowScrollTop] = useState(false);

  useEffect(() => {
    const onScroll = () => setShowScrollTop(window.scrollY > 320);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <footer className="relative mt-auto border-t border-[#DCE1F2] bg-[#EEF1FB] text-[#374151]">
      {/* Subtle signature top accent line matching the Executive Summary Bar */}
      <div
        aria-hidden="true"
        className="h-1 w-full bg-linear-to-r from-[#5EC4B2] via-[#7F91EE] to-[#5EC4B2]"
      />

      <div className="mx-auto max-w-7xl px-5 py-12 sm:px-8 lg:px-12">
        <div className="grid grid-cols-1 gap-10 sm:grid-cols-2 lg:grid-cols-12 lg:gap-8">
          {/* Column 1 (4 cols): Faculty Identity & Contact */}
          <div className="lg:col-span-4 space-y-4">
            <div className="flex items-center gap-3.5">
              <img
                src="/sci-kmutnb-logo.png"
                alt="ตราคณะวิทยาศาสตร์ประยุกต์ มจพ."
                className="h-12 w-12 shrink-0 object-contain"
              />
              <div className="min-w-0">
                <p className="font-heading text-[15px] font-bold text-[#1F2937] leading-snug">
                  คณะวิทยาศาสตร์ประยุกต์
                </p>
                <p className="text-xs text-[#5B6472] leading-snug">
                  มหาวิทยาลัยเทคโนโลยีพระจอมเกล้าพระนครเหนือ
                </p>
              </div>
            </div>

            <div className="space-y-2 text-[13px] text-[#4B5563]">
              <p className="flex items-start gap-2 leading-relaxed">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#5EC4B2]" />
                <span>
                  1518 ถนนประชาราษฎร์ 1 แขวงวงศ์สว่าง
                  <br />
                  เขตบางซื่อ กรุงเทพมหานคร 10800
                </span>
              </p>
              <p className="flex items-center gap-2">
                <Building2 className="h-4 w-4 shrink-0 text-[#7F91EE]" />
                <span>ส่วนงานวิจัย สำนักงานคณบดี</span>
              </p>
              <p className="flex items-center gap-2">
                <Phone className="h-4 w-4 shrink-0 text-[#7F91EE]" />
                <span className="tabular-nums">02-555-2000 ต่อ 4243</span>
              </p>
            </div>
          </div>

          {/* Column 2 (3 cols): Main Research Database Links */}
          <div className="lg:col-span-3 space-y-3.5">
            <h3 className="font-heading text-[13px] font-bold text-[#1F2937] tracking-wide">
              ฐานข้อมูลงานวิจัย
            </h3>
            <ul className="space-y-2.5 text-[13px] text-[#4B5563]">
              <li>
                <Link href="/records" className="hover:text-[#5668CD] transition-colors">
                  ผลงานตีพิมพ์ทั้งหมด
                </Link>
              </li>
              <li>
                <Link
                  href="/records?type=Journal%20Article"
                  className="hover:text-[#5668CD] transition-colors"
                >
                  บทความวารสาร (Publication)
                </Link>
              </li>
              <li>
                <Link
                  href="/records?type=Conference%20Proceeding"
                  className="hover:text-[#5668CD] transition-colors"
                >
                  บทความประชุมวิชาการ (Proceeding)
                </Link>
              </li>
              <li>
                <Link href="/projects" className="hover:text-[#5668CD] transition-colors">
                  ทุนและโครงการวิจัย
                </Link>
              </li>
              <li>
                <Link href="/researchers" className="hover:text-[#5668CD] transition-colors">
                  คณาจารย์และนักวิจัย
                </Link>
              </li>
            </ul>
          </div>

          {/* Column 3 (2 cols): Analytics & Operations */}
          <div className="lg:col-span-2 space-y-3.5">
            <h3 className="font-heading text-[13px] font-bold text-[#1F2937] tracking-wide">
              รายงานและการจัดการ
            </h3>
            <ul className="space-y-2.5 text-[13px] text-[#4B5563]">
              <li>
                <Link href="/dashboard" className="hover:text-[#5668CD] transition-colors">
                  แดชบอร์ดภาพรวม
                </Link>
              </li>
              <li>
                <Link href="/#kpi-section" className="hover:text-[#5668CD] transition-colors">
                  ตัวชี้วัดแผนงาน (KPI)
                </Link>
              </li>
              <li>
                <Link href="/upload" className="hover:text-[#5668CD] transition-colors">
                  นำเข้าข้อมูล Excel
                </Link>
              </li>
            </ul>
          </div>

          {/* Column 4 (3 cols): Related External Systems */}
          <div className="lg:col-span-3 space-y-3.5">
            <h3 className="font-heading text-[13px] font-bold text-[#1F2937] tracking-wide">
              ระบบที่เกี่ยวข้อง
            </h3>
            <ul className="space-y-2.5 text-[13px] text-[#4B5563]">
              <li>
                <a
                  href="https://research.kmutnb.ac.th/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 hover:text-[#5668CD] transition-colors"
                >
                  <span>ฐานข้อมูลงานวิจัย มจพ.</span>
                  <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[#8B93A3]" />
                </a>
              </li>
              <li>
                <a
                  href="http://sci.kmutnb.ac.th/rp/home"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 hover:text-[#5668CD] transition-colors"
                >
                  <span>ระบบเสนอโครงการวิจัยคณะฯ</span>
                  <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[#8B93A3]" />
                </a>
              </li>
              <li>
                <a
                  href="https://stri.kmutnb.ac.th/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 hover:text-[#5668CD] transition-colors"
                >
                  <span>สำนักวิจัยวิทยาศาสตร์และเทคโนโลยี</span>
                  <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[#8B93A3]" />
                </a>
              </li>
            </ul>
          </div>
        </div>
      </div>

      {/* Bottom Copyright Strip */}
      <div className="border-t border-[#DCE1F2] bg-[#E5EAF8]">
        <div className="mx-auto flex max-w-7xl flex-col gap-1.5 px-5 py-4 text-xs text-[#4B5563] sm:flex-row sm:items-center sm:justify-between sm:px-8 lg:px-12">
          <span>
            &copy; 2569 คณะวิทยาศาสตร์ประยุกต์ มหาวิทยาลัยเทคโนโลยีพระจอมเกล้าพระนครเหนือ
          </span>
          <span className="text-[#6B7280]">
            Faculty of Applied Science &middot; KMUTNB
          </span>
        </div>
      </div>

      {/* Clean Scroll-to-Top Button (appears only after scrolling down) */}
      <button
        type="button"
        onClick={scrollToTop}
        aria-label="เลื่อนขึ้นด้านบนสุด"
        className={`fixed bottom-6 right-6 z-40 flex h-10 w-10 items-center justify-center rounded-md bg-[#7F91EE] text-white shadow-[0_6px_16px_-4px_rgba(99,115,175,0.45)] transition-all duration-200 hover:bg-[#6C7FE4] ${
          showScrollTop
            ? "translate-y-0 opacity-100 pointer-events-auto"
            : "translate-y-3 opacity-0 pointer-events-none"
        }`}
      >
        <ArrowUp className="h-4 w-4" />
      </button>
    </footer>
  );
}
