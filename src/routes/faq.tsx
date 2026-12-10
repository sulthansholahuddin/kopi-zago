
import { createFileRoute } from "@tanstack/react-router";
import { CustomerShell } from "@/components/jago/CustomerShell";
import {
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
} from "@/components/ui/accordion";

const faqData = [
  {
    category: "Pemesanan",
    questions: [
      {
        question: "Bagaimana cara memesan minuman di Kopi Jago?",
        answer:
          "Pilih minuman yang kamu inginkan melalui halaman Menu. Tentukan ukuran minuman, tambahkan ke keranjang, kemudian lanjutkan ke checkout untuk menyelesaikan pemesanan.",
      },
      {
        question: "Apakah saya harus login untuk memesan?",
        answer:
          "Ya, kamu perlu masuk ke akun customer terlebih dahulu agar dapat menggunakan fitur pemesanan dan melihat riwayat pesanan.",
      },
      {
        question: "Bagaimana cara melihat status pesanan?",
        answer:
          "Buka halaman My Orders atau Pesanan pada akunmu untuk melihat informasi dan status pesanan.",
      },
    ],
  },
  {
    category: "Pembayaran",
    questions: [
      {
        question: "Metode pembayaran apa yang tersedia?",
        answer:
          "Pilihan pembayaran yang tersedia dapat dilihat pada halaman checkout, yaitu QRIS dan transfer. Pada versi aplikasi saat ini, proses pembayaran masih berupa simulasi.",
      },
      {
        question: "Bagaimana jika pembayaran mengalami kendala?",
        answer:
          "Periksa kembali informasi pembayaran dan status pesanan. Jika kendala masih terjadi, hubungi admin melalui fitur bantuan yang tersedia.",
      },
      {
        question: "Apakah pesanan dapat dibatalkan?",
        answer:
          "Jika ingin membatalkan pesanan, silakan hubungi admin dan sertakan informasi pesanan agar dapat diperiksa lebih lanjut.",
      },
    ],
  },
  {
    category: "Menu dan Minuman",
    questions: [
      {
        question: "Minuman apa saja yang tersedia di Kopi Jago?",
        answer:
          "Kamu dapat melihat berbagai pilihan minuman yang tersedia melalui halaman Menu pada website Kopi Jago.",
      },
      {
        question: "Apakah tersedia pilihan ukuran minuman?",
        answer:
          "Ya, beberapa menu menyediakan pilihan ukuran. Pilih ukuran yang diinginkan sebelum menambahkan minuman ke keranjang.",
      },
      {
        question: "Apakah harga minuman berbeda berdasarkan ukuran?",
        answer:
          "Harga minuman dapat menyesuaikan ukuran yang kamu pilih. Informasi harga akan ditampilkan pada pilihan menu.",
      },
    ],
  },
  {
    category: "Akun Customer",
    questions: [
      {
        question: "Bagaimana cara membuat akun Kopi Jago?",
        answer:
          "Pilih menu Register atau Daftar, kemudian isi informasi yang diminta pada formulir pendaftaran.",
      },
      {
        question: "Bagaimana jika saya lupa password?",
        answer:
          "Pilih fitur Lupa Password pada halaman login, kemudian ikuti petunjuk untuk mengatur ulang password akunmu.",
      },
      {
        question: "Apakah saya bisa mengubah informasi profil?",
        answer:
          "Ya, kamu dapat membuka halaman Profile untuk melihat dan mengelola informasi akun yang tersedia.",
      },
    ],
  },
  {
    category: "Energy Points",
    questions: [
      {
        question: "Apa itu Energy Points?",
        answer:
          "Energy Points merupakan fitur poin yang tersedia di Kopi Jago. Informasi mengenai poin dapat dilihat melalui halaman Energy Rewards.",
      },
      {
        question: "Di mana saya bisa melihat jumlah poin?",
        answer:
          "Masuk ke akun customer, kemudian buka halaman Energy Rewards untuk melihat informasi poin yang tersedia.",
      },
    ],
  },
  {
    category: "Bantuan Customer",
    questions: [
      {
        question: "Bagaimana jika saya mengalami kendala saat menggunakan website?",
        answer:
          "Kamu dapat menghubungi admin melalui fitur bantuan atau live chat yang tersedia pada website Kopi Jago.",
      },
      {
        question: "Bagaimana jika pesanan saya bermasalah?",
        answer:
          "Hubungi admin dan sampaikan nomor atau informasi pesanan serta kendala yang kamu alami agar dapat dibantu.",
      },
    ],
  },
];

function FAQPage() {
  return (
    <CustomerShell
      title="Frequently Asked Questions"
      subtitle="Temukan jawaban dari pertanyaan yang sering diajukan oleh customer Kopi Jago."
    >
      <div className="mx-auto max-w-4xl space-y-8">
        {faqData.map((section, sectionIndex) => (
          <section key={section.category}>
            <h2 className="mb-4 text-xl font-bold text-ink">
              {section.category}
            </h2>

            <Accordion type="single" collapsible className="jago-card px-5">
              {section.questions.map((item, questionIndex) => (
                <AccordionItem
                  key={item.question}
                  value={`section-${sectionIndex}-question-${questionIndex}`}
                >
                  <AccordionTrigger className="text-left text-base text-ink">
                    {item.question}
                  </AccordionTrigger>

                  <AccordionContent className="leading-relaxed text-muted-foreground">
                    {item.answer}
                  </AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          </section>
        ))}

        <div className="rounded-xl bg-ink p-8 text-center text-ink-foreground">
          <h2 className="text-xl font-bold">
            Masih membutuhkan bantuan?
          </h2>
          <p className="mt-2 text-sm text-ink-foreground/70">
            Jika pertanyaanmu belum terjawab, silakan hubungi admin Kopi Jago
            melalui fitur bantuan yang tersedia.
          </p>
        </div>
      </div>
    </CustomerShell>
  );
}

export const Route = createFileRoute("/faq")({
  component: FAQPage,
});
