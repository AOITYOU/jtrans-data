import java.io.*; import java.lang.reflect.*; import java.nio.file.*; import java.util.*;
public class Expand {
  public static void main(String[] a) throws Exception {
    Class<?> c = Class.forName("com.jtransdb.LanguageDatabase");
    Method m = c.getDeclaredMethod("read", String.class, String.class); m.setAccessible(true);
    Path out = Paths.get(a[1]); Files.createDirectories(out);
    int ok=0, bad=0;
    for (String line : Files.readAllLines(Paths.get(a[0]))) {
      String[] p = line.split("\t");
      try { byte[] b = (byte[]) m.invoke(null, p[1], p[2]); Files.write(out.resolve(p[0]), b); ok++; }
      catch (Throwable t) { bad++; if (bad<5) { Throwable r=t.getCause()!=null?t.getCause():t; System.err.println(p[0]+" "+r); } }
    }
    System.out.println("ok="+ok+" bad="+bad);
  }
}
