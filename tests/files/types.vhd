library ieee; use ieee.std_logic_1164.all; use ieee.numeric_std.all;
package pk is
  type color is (red, green, blue, 'q');
  type inner is record a : std_logic_vector(0 to 3); b : bit; e : color; end record;
  type inners is array (natural range <>) of inner;
  type outer is record i : inners(2 downto 1); r : real; t : time; end record;
  type grid is array (0 to 1, 1 to 2) of std_logic_vector(2 downto 0);
  type ints is array (natural range <>) of integer;
  type cells is array (natural range <>) of color;
  type slvs is array (natural range <>) of std_logic_vector;
  type open_rec is record v : std_logic_vector; k : integer; end record;
  type volt is range -1000 to 1000 units uv; mv = 10 uv; end units;
  subtype small is integer range 7 downto -7;
  signal global : std_logic_vector(3 downto 0) := "UX01";
end package;
library ieee; use ieee.std_logic_1164.all; use ieee.numeric_std.all; use work.pk.all;
entity leaf is generic (w : positive := 3; nm : string := "zz"); port (d : in std_logic_vector(w-1 downto 0); q : out std_logic; io : inout std_logic; b : buffer bit); end;
architecture a of leaf is signal mine : std_logic_vector(w-1 downto 0); begin mine <= not d; q <= d(0) after 1 ps; io <= 'Z', 'H' after 7 ns, 'L' after 9 ns, 'W' after 11 ns, '-' after 12 ns; b <= not b after 3 ns when now < 500 ns else b; end;
library ieee; use ieee.std_logic_1164.all; use ieee.numeric_std.all; use work.pk.all;
entity hard is end;
architecture t of hard is
  signal o : outer; signal g : grid; signal n : ints(3 to 5) := (1, -2, integer'high); signal c : cells(1 downto 0);
  signal s : slvs(0 to 1)(4 downto 0); signal q : open_rec(v(1 to 6)); signal v : volt := 3 mv; signal sm : small := -7;
  signal wide : unsigned(99 downto 0) := (others => '0'); signal empty : std_logic_vector(0 downto 1);
  signal ch : character := 'a'; signal bv : bit_vector(7 downto 0) := x"5A"; signal bo : boolean; signal bs : boolean_vector(0 to 2);
  signal sev : severity_level; signal one : std_logic_vector(5 downto 5); signal sg : signed(7 downto 0) := x"80"; signal nat : natural; signal \odd name\ : std_logic;
  signal d : std_logic; signal df : std_logic_vector(7 downto 0) := x"00";
begin
  gen : for i in 0 to 2 generate signal gs : std_logic; begin u : entity work.leaf generic map (w => i + 1) port map (df(i+3 downto 3), gs, open, open); end generate;
  gc : if true generate signal ff : integer := 5; begin ff <= ff + 1 after 13 ns when ff < 40; end generate;
  blk : block signal bb : bit; begin bb <= '1' after 2 fs; end block;
  process variable x : unsigned(99 downto 0) := (0 => '1', others => '0'); begin
    for i in 0 to 300 loop
      wait for 1500 ps; x := x(98 downto 0) & (x(99) xor x(37)); wide <= x; df <= std_logic_vector(to_unsigned(i mod 256, 8));
      o.i(1 + i mod 2).a(i mod 4) <= std_logic(x(0)); o.i(2).e <= color'val(i mod 4); o.r <= real(i) / 3.0; o.t <= now; g(i mod 2, 1 + i / 2 mod 2) <= std_logic_vector(to_unsigned(i mod 8, 3));
      n(3 + i mod 3) <= -i * 100000; c(i mod 2) <= color'val(i / 2 mod 4); s(i mod 2) <= std_logic_vector(to_unsigned(i mod 32, 5)); q.v(1 + i mod 6) <= '1'; q.k <= -i; v <= (i - 100) * 1 uv; sm <= i mod 15 - 7;
      ch <= character'val(i mod 256); bv <= not bv; bo <= not bo; bs(i mod 3) <= not bs(i mod 3); sev <= severity_level'val(i mod 4); one <= "X"; sg <= sg + 1; nat <= i; \odd name\ <= 'Z'; global <= "10ZX"; 
      d <= '1'; wait for 0 ns; d <= '0'; if i mod 5 = 0 then wait for 0 ns; d <= '1'; end if;
    end loop; wait;
  end process;
end;
