import Link from "next/link";
import { ExternalLink, MapPin, Phone } from "lucide-react";

export default function Footer() {
  return (
    <footer className="mt-auto bg-[#1E293B] text-slate-300">
      {/* KMUTNB 3px Institutional Gold-Orange-Crimson Top Accent Rule */}
      <div className="h-[3px] w-full bg-gradient-to-r from-[#EAB308] via-[#EA580C] to-[#B91C1C]" />

      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-8 md:flex-row md:items-start md:justify-between">
          {/* Institutional Crest & Contact */}
          <div className="flex items-start gap-4 max-w-md">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white/95 p-1.5 shadow-sm">
              <img
                src="/sci-kmutnb-logo.png"
                alt="ตราคณะวิทยาศาสตร์ประยุกต์ มจพ."
                className="h-full w-full object-contain"
              />
            </div>
            <div className="space-y-1.5">
              <p className="font-heading text-sm font-semibold text-white leading-snug">
                คณะวิทยาศาสตร์ประยุกต์
                <br />
                มหาวิทยาลัยเทคโนโลยีพระจอมเกล้าพระนครเหนือ
              </p>
              <p className="flex items-start gap-1.5 text-xs leading-relaxed text-slate-400">
                <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400/90" />
                <span>
                  1518 ถนนประชาราษฎร์ 1 แขวงวงศ์สว่าง เขตบางซื่อ กรุงเทพมหานคร 10800
                </span>
              </p>
              <p className="flex items-center gap-1.5 text-xs text-slate-400">
                <Phone className="h-3.5 w-3.5 shrink-0 text-amber-400/90" />
                <span>ส่วนงานวิจัย สำนักงานคณบดี • โทร. 02-555-2000 ต่อ 4243</span>
              </p>
            </div>
          </div>

          {/* Footer Navigation Columns */}
          <div className="flex flex-wrap gap-x-10 gap-y-6 text-xs">
            <div className="space-y-2.5">
              <p className="font-heading font-semibold text-amber-300 tracking-wide">
                เมนูระบบสารสนเทศ
              </p>
              <ul className="space-y-2 text-slate-300">
                <li>
                  <Link href="/dashboard" className="hover:text-amber-300 transition">
                    แดชบอร์ดภาพรวมสถิติ
                  </Link>
                </li>
                <li>
                  <Link href="/records" className="hover:text-amber-300 transition">
                    ทะเบียนผลงานตีพิมพ์
                  </Link>
                </li>
                <li>
                  <Link href="/projects" className="hover:text-amber-300 transition">
                    ทะเบียนทุนและโครงการวิจัย
                  </Link>
                </li>
                <li>
                  <Link href="/researchers" className="hover:text-amber-300 transition">
                    ทำเนียบคณาจารย์และนักวิจัย
                  </Link>
                </li>
                <li>
                  <Link href="/upload" className="hover:text-amber-300 transition">
                    นำเข้าข้อมูล Excel
                  </Link>
                </li>
              </ul>
            </div>

            <div className="space-y-2.5">
              <p className="font-heading font-semibold text-amber-300 tracking-wide">
                หน่วยงานและระบบที่เกี่ยวข้อง
              </p>
              <ul className="space-y-2 text-slate-300">
                <li>
                  <a
                    href="https://research.kmutnb.ac.th/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 hover:text-amber-300 transition"
                  >
                    <span>ฐานข้อมูลงานวิจัย มจพ.</span>
                    <ExternalLink className="h-3 w-3 text-slate-400" />
                  </a>
                </li>
                <li>
                  <a
                    href="http://sci.kmutnb.ac.th/rp/home"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 hover:text-amber-300 transition"
                  >
                    <span>ระบบเสนอโครงการวิจัยคณะฯ</span>
                    <ExternalLink className="h-3 w-3 text-slate-400" />
                  </a>
                </li>
                <li>
                  <a
                    href="https://stri.kmutnb.ac.th/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 hover:text-amber-300 transition"
                  >
                    <span>สำนักวิจัยวิทยาศาสตร์และเทคโนโลยี (STRI)</span>
                    <ExternalLink className="h-3 w-3 text-slate-400" />
                  </a>
                </li>
              </ul>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Legal Bar */}
      <div className="border-t border-slate-700/70 bg-[#151F2E]">
        <div className="mx-auto flex max-w-7xl flex-col gap-1.5 px-4 py-3.5 text-[11px] text-slate-400 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <span>
            © {new Date().getFullYear() + 543} ระบบบริหารจัดการงานวิจัยและผลงานตีพิมพ์ คณะวิทยาศาสตร์ประยุกต์ มจพ.
          </span>
          <span className="text-slate-500">
            Faculty of Applied Science • King Mongkut&apos;s University of Technology North Bangkok
          </span>
        </div>
      </div>
    </footer>
  );
}
