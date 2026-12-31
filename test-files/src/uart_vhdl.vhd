-- A small VHDL design. Make the waves with GHDL:
--   ghdl -a uart_vhdl.vhd && ghdl -e uart_vhdl && ghdl -r uart_vhdl --wave=uart_vhdl.ghw
library ieee;
use ieee.std_logic_1164.all;
use ieee.numeric_std.all;

entity uart_tx is
  port (
    clk, rst : in  std_logic;
    start    : in  std_logic;
    data     : in  std_logic_vector(7 downto 0);
    tx       : out std_logic;
    busy     : out boolean);
end entity;

architecture rtl of uart_tx is
  type state_t is (idle, start_bit, send, stop_bit);
  signal state : state_t := idle;
  signal shift : std_logic_vector(7 downto 0);
  signal count : integer range 0 to 7 := 0;
begin
  busy <= state /= idle;
  process (clk) begin
    if rising_edge(clk) then
      if rst = '1' then
        state <= idle; tx <= '1';
      else
        case state is
          when idle      => tx <= '1'; if start = '1' then shift <= data; state <= start_bit; end if;
          when start_bit => tx <= '0'; count <= 0; state <= send;
          when send      => tx <= shift(0); shift <= '0' & shift(7 downto 1);
                            if count = 7 then state <= stop_bit; else count <= count + 1; end if;
          when stop_bit  => tx <= '1'; state <= idle;
        end case;
      end if;
    end if;
  end process;
end architecture;

library ieee;
use ieee.std_logic_1164.all;
use ieee.numeric_std.all;

entity uart_vhdl is end entity;

architecture test of uart_vhdl is
  type packet_t is record
    valid : std_logic;
    data  : std_logic_vector(7 downto 0);
    level : integer;
  end record;
  type bytes_t is array (0 to 3) of std_logic_vector(7 downto 0);
  signal clk, rst, tx : std_logic := '0';
  signal busy   : boolean;
  signal packet : packet_t := ('0', x"00", -3);
  signal sent   : bytes_t := (others => (others => '0'));
  signal volts  : real := 0.0;
  signal bus_z  : unsigned(3 downto 0) := "ZZZZ";
  signal word   : string(1 to 5) := "hello";
  signal gap    : time := 0 ns;
begin
  clk <= not clk after 5 ns when now < 800 ns else '0';
  dut : entity work.uart_tx port map (clk, rst, packet.valid, packet.data, tx, busy);
  process begin
    rst <= '1'; wait for 22 ns; rst <= '0';
    for i in 0 to 3 loop
      packet <= ('1', std_logic_vector(to_unsigned(65 + i * 7, 8)), i * 5 - 3);
      bus_z <= to_unsigned(i * 5, 4);
      wait until rising_edge(clk) and busy;
      packet.valid <= '0'; bus_z <= "ZZZZ";
      wait until not busy;
      sent(i) <= packet.data; volts <= volts + 0.75; gap <= now;
      if i = 1 then word <= "world"; end if;
    end loop;
    wait;
  end process;
end architecture;
